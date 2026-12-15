import type { Demandeur } from "./demandeur";
import { ErreurApplication, SondageIntrouvable } from "./erreurs";
import type { GenerateurId, Horloge, PublieurEvenements, SondageRepository } from "./ports";

export class CreateurRequis extends ErreurApplication {
  readonly code = "createur-requis";
  constructor() { super("Seul le créateur du sondage peut le clôturer"); }
}

export class CloturerSondage {
  constructor(
    private readonly sondages: Pick<SondageRepository, "trouverParId" | "enregistrer">,
    private readonly evenements: PublieurEvenements,
    private readonly ids: GenerateurId,
    private readonly horloge: Horloge,
  ) {}

  async executer(sondageId: string, demandeur: Demandeur): Promise<void> {
    const sondage = await this.sondages.trouverParId(sondageId);
    if (!sondage) throw new SondageIntrouvable();
    if (sondage.createurId !== demandeur.id) throw new CreateurRequis();

    const maintenant = this.horloge.maintenant();
    sondage.cloturer(maintenant);
    await this.sondages.enregistrer(sondage);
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
  }
}
