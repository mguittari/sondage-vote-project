import json
import logging
import random


class PublicationJournal:
    def publier(self, evenement_id: str, resultats: dict) -> None:
        logging.info("resultats_publies evenement=%s resultats=%s", evenement_id,
                     json.dumps(resultats, ensure_ascii=False))


class NotificationJournal:
    def notifier(self, evenement_id: str, association_id: str, sondage_id: str, question: str) -> None:
        logging.info(
            "membres_notifies evenement=%s association=%s sondage=%s question=%s",
            evenement_id, association_id, sondage_id, question)


class PublicationAvecPannes:
    def __init__(self, publication, taux: float, aleatoire=random.random):
        if not 0 <= taux <= 1:
            raise ValueError("TAUX_ECHEC doit être compris entre 0 et 1")
        self.publication = publication
        self.taux = taux
        self.aleatoire = aleatoire

    def publier(self, evenement_id: str, resultats: dict) -> None:
        if self.aleatoire() < self.taux:
            raise RuntimeError("Panne simulée de publication des résultats")
        self.publication.publier(evenement_id, resultats)
