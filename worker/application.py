from typing import Protocol


class PublicationResultats(Protocol):
    def publier(self, evenement_id: str, resultats: dict) -> None: ...


class RegistreEvenements(Protocol):
    def est_traite(self, evenement_id: str) -> bool: ...
    def marquer_traite(self, evenement_id: str) -> None: ...


class NotificationMembres(Protocol):
    def notifier(self, evenement_id: str, association_id: str, sondage_id: str, question: str) -> None: ...


class CalculerEtPublierResultats:
    def __init__(self, publication: PublicationResultats, registre: RegistreEvenements):
        self.publication = publication
        self.registre = registre

    def executer(self, evenement: dict) -> None:
        evenement_id = evenement["evenementId"]
        if self.registre.est_traite(evenement_id):
            return
        compteurs = dict.fromkeys(evenement["options"], 0)
        for bulletin in evenement["bulletins"]:
            for choix in bulletin["choix"]:
                compteurs[choix] += 1
        self.publication.publier(evenement_id, {
            "sondageId": evenement["sondageId"],
            "associationId": evenement["associationId"],
            "nombreVotes": len(evenement["bulletins"]),
            "options": [{"option": option, "nombreChoix": n} for option, n in compteurs.items()],
        })
        self.registre.marquer_traite(evenement_id)


class NotifierPublication:
    def __init__(self, notification: NotificationMembres, registre: RegistreEvenements):
        self.notification = notification
        self.registre = registre

    def executer(self, evenement: dict) -> None:
        evenement_id = evenement["evenementId"]
        if self.registre.est_traite(evenement_id):
            return
        self.notification.notifier(
            evenement_id, evenement["associationId"], evenement["sondageId"], evenement["question"])
        self.registre.marquer_traite(evenement_id)
