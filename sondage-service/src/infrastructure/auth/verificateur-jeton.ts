import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Demandeur } from "../../application/demandeur";

/** Jeton absent, invalide ou expiré (HTTP 401). */
export class JetonInvalide extends Error {
  constructor() { super("Jeton d'accès absent, invalide ou expiré"); }
}

// Pannes de récupération des clés : le jeton n'est pas en cause, ce n'est donc pas un 401.
const PANNES_JWKS = ["ERR_JOSE_GENERIC", "ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID"];

/**
 * Vérifie les jetons d'accès émis par auth-service, sans le rappeler à chaque requête.
 * `cles` trouve la clé publique par le `kid` du jeton : le JWKS distant, mis en cache,
 * dans main.ts ; une clé locale dans les tests.
 */
export class VerificateurJeton {
  constructor(private readonly cles: JWTVerifyGetKey) {}

  /** Renvoie le demandeur décrit par l'en-tête `Authorization`, ou lève `JetonInvalide`. */
  async verifier(autorisation: string | undefined): Promise<Demandeur> {
    const jeton = autorisation?.match(/^Bearer (\S+)$/i)?.[1];
    if (!jeton) throw new JetonInvalide();
    try {
      const { payload } = await jwtVerify(jeton, this.cles, {
        algorithms: ["RS256"], // imposé ici, jamais lu dans le jeton
        issuer: "auth-service",
        audience: "sondage-service",
        requiredClaims: ["sub", "exp"],
      });
      if (payload.role !== "membre" && payload.role !== "admin") throw new JetonInvalide();
      return { id: payload.sub!, role: payload.role };
    } catch (erreur) {
      if (erreur instanceof errors.JOSEError && !PANNES_JWKS.includes(erreur.code)) throw new JetonInvalide();
      throw erreur;
    }
  }
}
