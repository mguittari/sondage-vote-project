import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { VerificateurJeton } from "../../src/infrastructure/auth/verificateur-jeton";

// Paire de clés de test : elle joue le rôle d'auth-service, dont aucun code n'est utilisé ici.
const { privateKey, publicKey } = await generateKeyPair("RS256");
export const clePublique = { ...(await exportJWK(publicKey)), kid: "cle-de-test", alg: "RS256" };

export const verificateurDeTest = new VerificateurJeton(createLocalJWKSet({ keys: [clePublique] }));

/** Jeton valide par défaut ; chaque test ne change que ce qu'il veut rendre invalide. */
export function jeton({ sub = "admin-1", role = "admin", iss = "auth-service", aud = "sondage-service", expireDans = 900, cle = privateKey } = {}) {
  const maintenant = Math.floor(Date.now() / 1000);
  return new SignJWT({ role })
    .setProtectedHeader({ alg: "RS256", kid: "cle-de-test" })
    .setSubject(sub).setIssuer(iss).setAudience(aud)
    .setIssuedAt(maintenant - 1000).setExpirationTime(maintenant + expireDans)
    .sign(cle);
}

export const bearer = (valeur: string) => ({ authorization: `Bearer ${valeur}` });
