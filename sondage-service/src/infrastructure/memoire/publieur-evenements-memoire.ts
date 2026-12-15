import type { SondageClos } from "../../application/evenements/sondage-clos";
import type { PublieurEvenements } from "../../application/ports";

export class PublieurEvenementsMemoire implements PublieurEvenements {
  private readonly messages: SondageClos[] = [];

  get evenements(): SondageClos[] { return structuredClone(this.messages); }

  async publier(evenement: SondageClos): Promise<void> {
    this.messages.push(structuredClone(evenement));
  }
}
