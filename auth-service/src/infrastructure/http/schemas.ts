import { z } from "zod";

/** Corps HTTP attendu pour l'inscription. L'objet est strict : aucun champ supplémentaire. */
export const SchemaInscription = z.strictObject({
  email: z.string().trim().min(3).max(254).email(),
  motDePasse: z.string().min(12).max(128),
});

// Pas de longueur minimale : la politique de mot de passe ne concerne que l'inscription.
export const SchemaConnexion = z.strictObject({
  email: z.string().trim().min(3).max(254).email(),
  motDePasse: z.string().min(1).max(128),
});

export const SchemaRefresh = z.strictObject({ refreshToken: z.string().min(1).max(128) });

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
