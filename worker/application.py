from typing import Protocol


class PublicationResultats(Protocol):
    def publier(self, evenement_id: str, resultats: dict) -> None: ...


class CalculerEtPublierResultats:
    def __init__(self, publication: PublicationResultats):
        self.publication = publication

    def executer(self, evenement: dict) -> None:
        compteurs = dict.fromkeys(evenement["options"], 0)
        for bulletin in evenement["bulletins"]:
            for choix in bulletin["choix"]:
                compteurs[choix] += 1
        self.publication.publier(evenement["evenementId"], {
            "sondageId": evenement["sondageId"],
            "associationId": evenement["associationId"],
            "nombreVotes": len(evenement["bulletins"]),
            "options": [{"option": option, "nombreChoix": n} for option, n in compteurs.items()],
        })
