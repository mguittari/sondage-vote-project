import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JSONWebKeySet, type JWK } from "jose";
import type { EmetteurJetonAcces } from "../../application/ports";
import type { Utilisateur } from "../../domain/modele";

const ALGORITHME = "RS256";
const DUREE_SECONDES = 15 * 60;

export interface ConfigurationJwt {
  readonly emetteur: string;
  readonly audience: string;
}

export class EmetteurJwtRs256 implements EmetteurJetonAcces {
  private constructor(
    private readonly clePrivee: CryptoKey,
    private readonly clePublique: JWK & { kid: string },
    private readonly config: ConfigurationJwt,
  ) { }

  /** Crée un émetteur avec une nouvelle paire de clés, perdue au redémarrage. */
  static async generer(config: ConfigurationJwt): Promise<EmetteurJwtRs256> {
    const { privateKey, publicKey } = await generateKeyPair(ALGORITHME, { modulusLength: 2048 });
    const jwk = await exportJWK(publicKey);
    const kid = await calculateJwkThumbprint(jwk); // empreinte de la clé (RFC 7638)
    return new EmetteurJwtRs256(privateKey, { ...jwk, kid, alg: ALGORITHME, use: "sig" }, config);
  }

  /** Signe un JWT de 15 minutes avec l'identifiant et le rôle. */
  emettre(utilisateur: Pick<Utilisateur, "id" | "role">, maintenant: Date): Promise<string> {
    const iat = Math.floor(maintenant.getTime() / 1000); // les dates d'un JWT sont en secondes
    return new SignJWT({ role: utilisateur.role })
      .setProtectedHeader({ alg: ALGORITHME, kid: this.clePublique.kid })
      .setSubject(utilisateur.id)
      .setIssuer(this.config.emetteur)
      .setAudience(this.config.audience)
      .setIssuedAt(iat)
      .setExpirationTime(iat + DUREE_SECONDES)
      .sign(this.clePrivee);
  }

  /** Clé publique, pour que les autres services vérifient les signatures. */
  jwks(): JSONWebKeySet {
    return { keys: [{ ...this.clePublique }] };
  }
}
