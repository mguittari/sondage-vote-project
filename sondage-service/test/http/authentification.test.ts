import { generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { CreerSondage } from "../../src/application/creer-sondage";
import { MembreRequis } from "../../src/application/voter";
import { VerificateurJeton } from "../../src/infrastructure/auth/verificateur-jeton";
import { construireApp } from "../../src/infrastructure/http/app";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { bearer, clePublique, jeton, verificateurDeTest } from "./jetons-de-test";
import { limiteurDeTest } from "./limiteur-de-test";

const payload = {
  question: "Où se réunir ?",
  options: ["Aix", "Toulon"],
  mode: "unique",
  periode: { debut: "2026-01-01T00:00:00Z", fin: "2027-12-31T00:00:00Z" },
  associationId: "association-1",
};

const inutilise = { executer: async (): Promise<never> => { throw new Error("inutilisé"); } };

async function creer(headers: Record<string, string>, corps: object = payload, verificateur = verificateurDeTest) {
  const creerSondage = new CreerSondage(
    { existe: async () => true }, new SondageRepositoryMemoire(), { nouveau: () => "s-1" },
    new PublieurEvenementsMemoire(), { maintenant: () => new Date() });
  const app = await construireApp(creerSondage, verificateur, inutilise, inutilise, inutilise, inutilise, inutilise, limiteurDeTest());
  return app.inject({ method: "POST", url: "/sondages", headers, payload: corps });
}

describe("Authentification", () => {
  const autreCle = async () => (await generateKeyPair("RS256")).privateKey;
  // Attaque classique : signer en HS256 avec la clé publique, connue de tous, comme secret.
  const hs256 = () => new SignJWT({ role: "admin" }).setProtectedHeader({ alg: "HS256", kid: "cle-de-test" })
    .setSubject("pirate").setIssuer("auth-service").setAudience("sondage-service").setExpirationTime("15m")
    .sign(new TextEncoder().encode(JSON.stringify(clePublique)));

  it.each<[string, () => Promise<Record<string, string>>]>([
    ["sans jeton", async () => ({})],
    ["jeton illisible", async () => bearer("nimporte.quoi")],
    ["jeton expiré", async () => bearer(await jeton({ expireDans: -1 }))],
    ["mauvaise audience", async () => bearer(await jeton({ aud: "autre-service" }))],
    ["mauvais émetteur", async () => bearer(await jeton({ iss: "inconnu" }))],
    ["signé par une autre clé", async () => bearer(await jeton({ cle: await autreCle() }))],
    ["signé en HS256", async () => bearer(await hs256())],
    ["rôle inconnu", async () => bearer(await jeton({ role: "pirate" }))],
  ])("401 : %s", async (_cas, headers) => {
    const r = await creer(await headers());
    expect(r.statusCode).toBe(401);
    expect(r.headers["www-authenticate"]).toBe("Bearer");
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json().type).toBe("https://exemple.fr/problemes/jeton-invalide");
  });

  it("403 : rôle insuffisant", async () => {
    const r = await creer(bearer(await jeton({ role: "membre" })));
    expect(r.statusCode).toBe(403);
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json().type).toBe("https://exemple.fr/problemes/role-insuffisant");
  });

  it("403 : vote d'un demandeur qui n'est pas membre de l'association", async () => {
    const voter = { executer: async (): Promise<never> => { throw new MembreRequis(); } };
    const app = await construireApp(inutilise, verificateurDeTest, inutilise, inutilise, inutilise, voter, inutilise, limiteurDeTest());
    const r = await app.inject({
      method: "POST",
      url: "/sondages/11111111-1111-4111-8111-111111111111/votes",
      headers: bearer(await jeton({ role: "membre" })),
      payload: { options: ["Aix"] },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().type).toBe("https://exemple.fr/problemes/membre-requis");
  });

  it("201 : le créateur est celui du jeton", async () => {
    const r = await creer(bearer(await jeton({ sub: "ada" })));
    expect(r.statusCode).toBe(201);
    expect(r.json().createurId).toBe("ada");
  });

  it("400 : le client ne peut pas choisir le créateur", async () => {
    const r = await creer(bearer(await jeton()), { ...payload, createurId: "quelqu-un-d-autre" });
    expect(r.statusCode).toBe(400);
  });

  it("500 sans détail interne, et non 401, si les clés sont inaccessibles", async () => {
    const enPanne = new VerificateurJeton(async () => { throw new Error("connexion refusée à auth-service"); });
    const r = await creer(bearer(await jeton()), payload, enPanne);
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain("auth-service");
  });

  it("laisse /sante accessible sans jeton", async () => {
    const app = await construireApp(inutilise, verificateurDeTest, inutilise, inutilise, inutilise, inutilise, inutilise, limiteurDeTest());
    expect((await app.inject("/sante")).statusCode).toBe(200);
  });
});
