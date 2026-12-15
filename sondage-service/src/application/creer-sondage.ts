import { Sondage, type NouveauSondage } from "../domain/sondage";
import { RoleInsuffisant, type Demandeur } from "./demandeur";
import { ErreurApplication } from "./erreurs";
import type { AssociationRepository, GenerateurId, SondageRepository } from "./ports";

export class AssociationIntrouvable extends ErreurApplication {
  readonly code = "association-introuvable";
  constructor() { super("Association introuvable"); }
}

export class CreerSondage {
  constructor(
    private readonly associations: AssociationRepository,
    private readonly sondages: SondageRepository,
    private readonly ids: GenerateurId,
  ) {}

  /** Réservé aux administrateurs. Le créateur est le demandeur. */
  async executer(commande: Omit<NouveauSondage, "id" | "createurId">, demandeur: Demandeur): Promise<Sondage> {
    if (demandeur.role !== "admin") throw new RoleInsuffisant("admin");
    if (!await this.associations.existe(commande.associationId)) {
      throw new AssociationIntrouvable();
    }

    const sondage = Sondage.creer({ ...commande, createurId: demandeur.id, id: this.ids.nouveau() });
    await this.sondages.enregistrer(sondage);
    return sondage;
  }
}
