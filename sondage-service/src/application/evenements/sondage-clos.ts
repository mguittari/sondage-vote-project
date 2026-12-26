/** Instantané autonome pour calculer et publier les résultats sans rappeler l'API. */
export interface SondageClos {
  readonly type: "SondageClos";
  readonly evenementId: string;
  readonly date: string;
  readonly sondageId: string;
  readonly associationId: string;
  readonly question: string;
  readonly options: readonly string[];
  // Les identités des votants ne sont pas nécessaires au calcul.
  readonly bulletins: ReadonlyArray<{ readonly choix: readonly string[] }>;
}
