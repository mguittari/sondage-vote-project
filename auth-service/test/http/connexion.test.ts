import type { FastifyInstance } from "fastify";
import { createLocalJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import { appDeTest } from "./app-de-test";

const ADA = { email: "ada@exemple.fr", motDePasse: "correct horse battery" };

describe("POST /auth/connexion", () => {
  let app: FastifyInstance;
  let id: string;
  const connexion = (payload: object) => app.inject({ method: "POST", url: "/auth/connexion", payload });

  beforeEach(async () => {
    app = await appDeTest();
    id = (await app.inject({ method: "POST", url: "/auth/inscription", payload: ADA })).json().id;
  });

  it("200 : un jeton aux claims attendus, vérifiable avec le JWKS publié", async () => {
    const r = await connexion(ADA);
    expect(r.statusCode).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const { jetonAcces, refreshToken } = r.json();
    expect(refreshToken).toMatch(/^[\w-]{43}$/); // 32 octets en base64url

    const charge = decodeJwt(jetonAcces);
    expect(charge).toMatchObject({ sub: id, role: "membre", iss: "auth-service", aud: "sondage-service" });
    expect(charge.exp! - charge.iat!).toBe(900);

    const jwks = (await app.inject("/.well-known/jwks.json")).json();
    expect(jwks.keys.map((c: { kid: string }) => c.kid)).toEqual([decodeProtectedHeader(jetonAcces).kid]);
    await expect(jwtVerify(jetonAcces, createLocalJWKSet(jwks), { algorithms: ["RS256"] })).resolves.toBeDefined();
  });

  it("401 identique pour un e-mail inconnu et un mauvais mot de passe", async () => {
    const inconnu = await connexion({ ...ADA, email: "bob@exemple.fr" });
    const mauvais = await connexion({ ...ADA, motDePasse: "faux" });
    expect(inconnu.statusCode).toBe(401);
    expect(inconnu.headers["content-type"]).toContain("application/problem+json");
    expect(inconnu.json().type).toBe("https://exemple.fr/problemes/identifiants-invalides");
    expect(mauvais.statusCode).toBe(401);
    expect(mauvais.json()).toEqual(inconnu.json());
  });

  it("400 avec le détail par champ si le mot de passe manque", async () => {
    const r = await connexion({ email: ADA.email });
    expect(r.statusCode).toBe(400);
    expect(r.json().erreurs).toEqual([expect.objectContaining({ champ: "motDePasse" })]);
  });
});
