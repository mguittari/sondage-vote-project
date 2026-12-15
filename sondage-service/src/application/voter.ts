import type { Vote } from "../domain/sondage";
import type { Demandeur } from "./demandeur";
import { ErreurApplication, SondageIntrouvable } from "./erreurs";
import type { GenerateurId, Horloge, MembreRepository, SondageRepository } from "./ports";

export { SondageIntrouvable };

export class MembreRequis extends ErreurApplication {
  readonly code = "membre-requis";
  constructor() { super("Le vote est réservé aux membres de l'association"); }
}

export class Voter {
  constructor(
    private readonly sondages: SondageRepository,
    private readonly membres: MembreRepository,
    private readonly ids: GenerateurId,
    private readonly horloge: Horloge,
  ) {}

  /** Le votant est le demandeur : on ne peut pas voter à la place d'un autre. */
  async executer(commande: { sondageId: string; choix: string[] }, demandeur: Demandeur): Promise<Vote> {
    const sondage = await this.sondages.trouverParId(commande.sondageId);
    if (!sondage) throw new SondageIntrouvable();
    if (!await this.membres.appartientA(sondage.associationId, demandeur.id)) {
      throw new MembreRequis();
    }

    const vote = sondage.voter(
      this.ids.nouveau(),
      demandeur.id,
      commande.choix,
      this.horloge.maintenant(),
    );
    await this.sondages.enregistrer(sondage);
    return vote;
  }
}
