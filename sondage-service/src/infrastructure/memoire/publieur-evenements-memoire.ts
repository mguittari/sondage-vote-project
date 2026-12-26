import type { SondageClos } from "../../application/evenements/sondage-clos";
import type { SondagePublie } from "../../application/evenements/sondage-publie";
import type { PublieurEvenements } from "../../application/ports";

export class PublieurEvenementsMemoire implements PublieurEvenements {
  private readonly messages: (SondageClos | SondagePublie)[] = [];

  get evenements(): (SondageClos | SondagePublie)[] { return structuredClone(this.messages); }

  async publier(evenement: SondageClos | SondagePublie): Promise<void> {
    this.messages.push(structuredClone(evenement));
  }
}
