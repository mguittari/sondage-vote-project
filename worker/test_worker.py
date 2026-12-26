import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

from application import CalculerEtPublierResultats, NotifierPublication
from publication import PublicationAvecPannes


class PublicationTest:
    def __init__(self):
        self.appels = []

    def publier(self, evenement_id, resultats):
        self.appels.append((evenement_id, resultats))


class RegistreTest:
    def __init__(self):
        self.traites = set()

    def est_traite(self, evenement_id):
        return evenement_id in self.traites

    def marquer_traite(self, evenement_id):
        self.traites.add(evenement_id)


class NotificationTest:
    def __init__(self):
        self.appels = []
        self.echouer = False

    def notifier(self, evenement_id, association_id, sondage_id, question):
        if self.echouer:
            raise RuntimeError("notification indisponible")
        self.appels.append((evenement_id, association_id, sondage_id, question))


class WorkerTests(unittest.TestCase):
    def setUp(self):
        schema_path = Path(__file__).parent.parent / "contrats/evenements/sondage-clos.schema.json"
        self.schema = json.loads(schema_path.read_text(encoding="utf-8"))
        self.validator = Draft202012Validator(self.schema, format_checker=FormatChecker())
        self.event = {
            "type": "SondageClos", "evenementId": "11111111-1111-4111-8111-111111111111",
            "date": "2026-12-15T12:00:00Z", "sondageId": "22222222-2222-4222-8222-222222222222",
            "associationId": "association-1", "question": "Où ?", "options": ["Aix", "Toulon"],
            "bulletins": [{"choix": ["Aix"]}, {"choix": ["Aix", "Toulon"]}],
        }

    def test_schema_accepte_et_rejette(self):
        self.assertEqual(list(self.validator.iter_errors(self.event)), [])
        self.assertTrue(list(self.validator.iter_errors({**self.event, "options": ["Aix"]})))
        self.assertTrue(list(self.validator.iter_errors({**self.event, "extra": True})))

    def test_calcul_compte_les_bulletins_et_choix(self):
        sortie = PublicationTest()
        CalculerEtPublierResultats(sortie, RegistreTest()).executer(self.event)
        self.assertEqual(sortie.appels, [(self.event["evenementId"], {
            "sondageId": self.event["sondageId"], "associationId": "association-1", "nombreVotes": 2,
            "options": [{"option": "Aix", "nombreChoix": 2}, {"option": "Toulon", "nombreChoix": 1}],
        })])

    def test_decorateur_simule_les_pannes_et_reussit_apres(self):
        sortie = PublicationTest()
        valeurs = iter([0.1, 0.1, 0.9])
        avec_pannes = PublicationAvecPannes(sortie, 0.5, lambda: next(valeurs))
        for _ in range(2):
            with self.assertRaises(RuntimeError):
                avec_pannes.publier("event-1", {})
        avec_pannes.publier("event-1", {"nombreVotes": 0})
        self.assertEqual(len(sortie.appels), 1)

    def test_le_meme_evenement_deux_fois_ne_publie_qu_une_fois(self):
        sortie = PublicationTest()
        registre = RegistreTest()
        use_case = CalculerEtPublierResultats(sortie, registre)

        use_case.executer(self.event)
        use_case.executer(self.event)

        self.assertEqual(len(sortie.appels), 1)
        self.assertEqual(registre.traites, {self.event["evenementId"]})

    def test_un_echec_de_publication_reste_rejouable(self):
        sortie = PublicationTest()
        registre = RegistreTest()
        valeurs = iter([0.1, 0.9])
        use_case = CalculerEtPublierResultats(
            PublicationAvecPannes(sortie, 0.5, lambda: next(valeurs)), registre)

        with self.assertRaises(RuntimeError):
            use_case.executer(self.event)
        self.assertEqual(registre.traites, set())
        use_case.executer(self.event)

        self.assertEqual(len(sortie.appels), 1)
        self.assertEqual(registre.traites, {self.event["evenementId"]})

    def test_second_evenement_valide_et_notification_idempotente(self):
        second = {
            "type": "SondagePublie", "evenementId": "33333333-3333-4333-8333-333333333333",
            "date": "2026-12-15T12:00:00Z", "sondageId": self.event["sondageId"],
            "associationId": "association-1", "question": "Où ?",
        }
        chemin = Path(__file__).parent.parent / "contrats/evenements/sondage-publie.schema.json"
        schema = json.loads(chemin.read_text(encoding="utf-8"))
        validateur = Draft202012Validator(schema, format_checker=FormatChecker())
        self.assertEqual(list(validateur.iter_errors(second)), [])
        self.assertTrue(list(validateur.iter_errors({**second, "bulletins": []})))

        notification = NotificationTest()
        registre = RegistreTest()
        usage = NotifierPublication(notification, registre)
        notification.echouer = True
        with self.assertRaises(RuntimeError):
            usage.executer(second)
        self.assertEqual(registre.traites, set())
        notification.echouer = False
        usage.executer(second)
        usage.executer(second)
        self.assertEqual(notification.appels, [(
            second["evenementId"], "association-1", second["sondageId"], "Où ?")])


if __name__ == "__main__":
    unittest.main()
