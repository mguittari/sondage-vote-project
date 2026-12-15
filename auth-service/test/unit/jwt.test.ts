import { createLocalJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { EmetteurJwtRs256 } from "../../src/infrastructure/crypto/jwt";

const CONFIG = { emetteur: "auth-service", audience: "sondage-service" };
const MAINTENANT = new Date("2026-12-14T10:00:00Z");
const IAT = MAINTENANT.getTime() / 1000;

describe("EmetteurJwtRs256", () => {
  it("signe en RS256 un jeton de 15 minutes, vérifiable avec le JWKS", async () => {
    const emetteur = await EmetteurJwtRs256.generer(CONFIG);
    const jeton = await emetteur.emettre({ id: "u-1", role: "membre" }, MAINTENANT);

    expect(decodeProtectedHeader(jeton)).toEqual({ alg: "RS256", kid: emetteur.jwks().keys[0].kid });
    expect(decodeJwt(jeton)).toEqual({
      sub: "u-1", role: "membre", iss: "auth-service", aud: "sondage-service", iat: IAT, exp: IAT + 900,
    });
    await jwtVerify(jeton, createLocalJWKSet(emetteur.jwks()), { currentDate: MAINTENANT });
  });

  it("ne publie que la clé publique, avec un nouveau kid à chaque démarrage", async () => {
    const [a] = (await EmetteurJwtRs256.generer(CONFIG)).jwks().keys;
    const [b] = (await EmetteurJwtRs256.generer(CONFIG)).jwks().keys;
    expect(Object.keys(a).sort()).toEqual(["alg", "e", "kid", "kty", "n", "use"]);
    expect(a.kid).not.toBe(b.kid);
  });
});
