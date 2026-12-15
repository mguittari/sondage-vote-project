import type { Sondage } from "../domain/sondage";
import type { Demandeur } from "./demandeur";
import { ErreurApplication, SondageIntrouvable } from "./erreurs";
import type { Horloge, SondageRepository } from "./ports";

/** Le demandeur n'est ni le créateur du sondage, ni un admin (HTTP 403). */
export class ClotureReservee extends ErreurApplication {
  readonly code = "cloture-reservee";
  constructor() { super("Seuls le créateur du sondage et les administrateurs peuvent le clôturer"); }
}

export class CloturerSondage {
  constructor(
    private readonly sondages: SondageRepository,
    private readonly horloge: Horloge,
  ) {}

  /** Règle d'autorisation « propriétaire de la ressource » : le créateur, ou un admin. */
  async executer(sondageId: string, demandeur: Demandeur): Promise<Sondage> {
    const sondage = await this.sondages.trouverParId(sondageId);
    if (!sondage) throw new SondageIntrouvable();
    if (demandeur.id !== sondage.createurId && demandeur.role !== "admin") {
      throw new ClotureReservee();
    }

    sondage.clore(this.horloge.maintenant());
    await this.sondages.enregistrer(sondage);
    return sondage;
  }
}
