import type { Sondage } from "../domain/sondage";
import { ErreurApplication } from "./erreurs";
import type { CodecCurseurSondage, SondageRepository } from "./ports";

export class RequeteSondagesInvalide extends ErreurApplication {
  readonly code = "requete-sondages-invalide";
  constructor(message: string) { super(message); }
}

export interface PageSondages {
  sondages: Sondage[];
  prochainCurseur: string | null;
}

export class ListerSondages {
  constructor(
    private readonly sondages: Pick<SondageRepository, "listerParAssociation">,
    private readonly curseurs: CodecCurseurSondage,
  ) {}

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
    const position = commande.curseur === undefined ? undefined : this.curseurs.decoder(commande.curseur);

    const resultats = await this.sondages.listerParAssociation(commande.associationId, position, limite + 1);
    const aUnePageSuivante = resultats.length > limite;
    const page = resultats.slice(0, limite);
    return {
      sondages: page,
      prochainCurseur: aUnePageSuivante ? this.curseurs.encoder({
        debut: page[page.length - 1].periode.dateDebut,
        id: page[page.length - 1].id,
      }) : null,
    };
  }
}
