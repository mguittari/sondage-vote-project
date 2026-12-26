import type { Sondage } from "../domain/sondage";
import type { Demandeur } from "./demandeur";
import { ErreurApplication, SondageIntrouvable } from "./erreurs";
import type { GenerateurId, Horloge, PublieurEvenements, SondageRepository } from "./ports";

/** Le demandeur n'est ni le créateur du sondage, ni un admin. */
export class ClotureReservee extends ErreurApplication {
  readonly code = "cloture-reservee";
  constructor() { super("Seuls le créateur du sondage et les administrateurs peuvent le clôturer"); }
}

export class CloturerSondage {
  constructor(
    private readonly sondages: Pick<SondageRepository, "trouverParId" | "enregistrer">,
    private readonly evenements: PublieurEvenements,
    private readonly ids: GenerateurId,
    private readonly horloge: Horloge,
  ) {}

  /** Règle d'autorisation « propriétaire de la ressource » : le créateur, ou un admin. */
  async executer(sondageId: string, demandeur: Demandeur): Promise<Sondage> {
    const sondage = await this.sondages.trouverParId(sondageId);
    if (!sondage) throw new SondageIntrouvable();
    if (demandeur.id !== sondage.createurId && demandeur.role !== "admin") {
      throw new ClotureReservee();
    }

    const maintenant = this.horloge.maintenant();
    sondage.clore(maintenant);
    await this.sondages.enregistrer(sondage);
    // Publié seulement après l'enregistrement réussi : une clôture refusée ne publie rien.
    await this.evenements.publier({
      type: "SondageClos",
      evenementId: this.ids.nouveau(),
      date: maintenant.toISOString(),
      sondageId: sondage.id,
      associationId: sondage.associationId,
      question: sondage.question,
      options: [...sondage.options],
      bulletins: sondage.votes.map(vote => ({ choix: [...vote.options] })),
    });
    return sondage;
  }
}
