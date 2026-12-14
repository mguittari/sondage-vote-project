import type { Sondage } from "../domain/sondage";
import { ErreurApplication } from "./erreurs";
import type { SondageRepository } from "./ports";

export class RequeteSondagesInvalide extends ErreurApplication {
  readonly code = "requete-sondages-invalide";
  constructor(message: string) { super(message); }
}

export interface PageSondages {
  sondages: Sondage[];
  prochainCurseur: string | null;
}

export class ListerSondages {
  constructor(private readonly sondages: Pick<SondageRepository, "listerParAssociation">) {}

  async executer(commande: {
    associationId: string;
    limite?: number;
    curseur?: string;
  }): Promise<PageSondages> {
    const limite = commande.limite ?? 20;
    if (commande.associationId.trim() === "") {
      throw new RequeteSondagesInvalide("Le paramètre associationId est obligatoire");
    }
    if (!Number.isInteger(limite) || limite < 1 || limite > 100) {
      throw new RequeteSondagesInvalide("Le paramètre limite doit être compris entre 1 et 100");
    }
    if (commande.curseur !== undefined && commande.curseur.trim() === "") {
      throw new RequeteSondagesInvalide("Le paramètre curseur ne peut pas être vide");
    }

    const tousLesSondages = await this.sondages.listerParAssociation(commande.associationId);
    let debut = 0;
    if (commande.curseur !== undefined) {
      const indexCurseur = tousLesSondages.findIndex(sondage => sondage.id === commande.curseur);
      if (indexCurseur < 0) {
        throw new RequeteSondagesInvalide("Le curseur ne correspond à aucun sondage de cette association");
      }
      debut = indexCurseur + 1;
    }

    const page = tousLesSondages.slice(debut, debut + limite);
    const aUnePageSuivante = debut + page.length < tousLesSondages.length;
    return {
      sondages: page,
      prochainCurseur: aUnePageSuivante ? page[page.length - 1].id : null,
    };
  }
}
