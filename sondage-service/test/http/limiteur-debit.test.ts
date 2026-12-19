import { expect, it } from "vitest";
import { construireApp } from "../../src/infrastructure/http/app";
import { LimiteurDebitMemoire } from "../../src/infrastructure/memoire/limiteur-debit-memoire";
import { bearer, jeton, verificateurDeTest } from "./jetons-de-test";

const inutilise = { executer: async (): Promise<never> => { throw new Error("inutilisé"); } };
const lister = { executer: async () => ({ sondages: [], prochainCurseur: null }) };
const url = "/sondages?associationId=association-1";

const appLimitee = (limite: number) => construireApp(
  inutilise, verificateurDeTest, inutilise, lister, inutilise, inutilise, inutilise,
  new LimiteurDebitMemoire(limite, 60_000, () => 0),
);

it("la requête de trop reçoit 429 et Retry-After, les 401 comptent", async () => {
  const app = await appLimitee(2);
  const headers = bearer(await jeton());

  const ok = await app.inject({ url, headers });
  expect(ok.statusCode).toBe(200);
  expect(ok.headers).toMatchObject({ "ratelimit-limit": "2", "ratelimit-remaining": "1" });

  const sansJeton = await app.inject(url);
  expect(sansJeton.statusCode).toBe(401);
  expect(sansJeton.headers).toMatchObject({ "ratelimit-limit": "2", "ratelimit-remaining": "0" });

  const refus = await app.inject({ url, headers });
  expect(refus.statusCode).toBe(429);
  expect(refus.headers["content-type"]).toContain("application/problem+json");
  expect(refus.headers).toMatchObject({ "retry-after": "60", "ratelimit-limit": "2", "ratelimit-remaining": "0" });
  expect(refus.json()).toMatchObject({ type: "https://exemple.fr/problemes/trop-de-requetes", status: 429, instance: url });
});

it("santé et documentation ne sont pas limitées", async () => {
  const app = await appLimitee(0);
  for (const route of ["/sante", "/docs/json"]) {
    const r = await app.inject(route);
    expect(r.statusCode).toBe(200);
    expect(r.headers).not.toHaveProperty("ratelimit-limit");
  }
});
