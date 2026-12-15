import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

from application import CalculerEtPublierResultats
from publication import PublicationAvecPannes


class PublicationTest:
    def __init__(self):
        self.appels = []

    def publier(self, evenement_id, resultats):
        self.appels.append((evenement_id, resultats))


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
        CalculerEtPublierResultats(sortie).executer(self.event)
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


if __name__ == "__main__":
    unittest.main()
