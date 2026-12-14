import { z } from "zod";

const TexteNonVide = z.string().min(1).max(128);
const DateHeureIso = z.string().datetime({ offset: true });

/** Corps envoyé à POST /sondages. Les contraintes métier restent dans le domaine. */
export const SchemaNouveauSondage = z.strictObject({
  question: z.string().min(1).max(500),
  // Le domaine vérifie le minimum de deux options et les doublons.
  options: z.array(TexteNonVide).max(20),
  mode: z.enum(["unique", "multiple"]),
  periode: z.strictObject({
    debut: DateHeureIso,
    fin: DateHeureIso,
  }),
  associationId: TexteNonVide,
  createurId: TexteNonVide,
});

/** Paramètres de GET /sondages. Une limite est transportée comme texte dans l'URL,
 * puis convertie ici en nombre entier avant d'appeler le cas d'usage. */
export const SchemaListeSondagesQuery = z.strictObject({
  associationId: TexteNonVide,
  limite: z.string()
    .regex(/^\d+$/, "Doit être un entier")
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .optional(),
  curseur: z.string().min(1).max(2048).optional(),
});

/** Paramètre partagé par les routes qui consultent ou modifient un sondage. */
export const SchemaParametresSondage = z.strictObject({
  id: z.string().uuid(),
});

/** Corps de POST /sondages/:id/votes. Bulletin vide et doublons relèvent du domaine. */
export const SchemaNouveauVote = z.strictObject({
  votantId: TexteNonVide,
  options: z.array(TexteNonVide).max(20),
});

export class EntreeInvalide extends Error {
  constructor(readonly erreurs: { champ: string; message: string }[]) {
    super("Entrée invalide");
  }
}

export function valider<T>(schema: z.ZodType<T>, donnees: unknown): T {
  const resultat = schema.safeParse(donnees);
  if (!resultat.success) {
    const erreurs = resultat.error.issues.flatMap((issue) => {
      const chemin = issue.path.map(String);
      if (issue.code === "unrecognized_keys") {
        return issue.keys.map((cle) => ({
          champ: [...chemin, cle].join("."),
          message: "Champ inconnu",
        }));
      }
      return [{ champ: chemin.join(".") || "corps", message: issue.message }];
    });
    throw new EntreeInvalide(erreurs);
  }
  return resultat.data;
}
