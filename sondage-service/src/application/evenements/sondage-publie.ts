/** Données nécessaires pour notifier les membres sans rappeler l'API. */
export interface SondagePublie {
  readonly type: "SondagePublie";
  readonly evenementId: string;
  readonly date: string;
  readonly sondageId: string;
  readonly associationId: string;
  readonly question: string;
}
