import { expect, it } from "vitest";
import { LimiteurDebitMemoire } from "../../src/infrastructure/memoire/limiteur-debit-memoire";
import { appDeTest } from "./app-de-test";

const payload = { email: "inconnu@exemple.fr", motDePasse: "faux" };

it("six connexions ratées en une minute : cinq 401 puis 429, rouvert à la fenêtre suivante", async () => {
  let t = 0;
  const app = await appDeTest(new LimiteurDebitMemoire(5, 60_000, () => t));
  const connexion = (remoteAddress = "10.0.0.1") =>
    app.inject({ method: "POST", url: "/auth/connexion", payload, remoteAddress });

  for (const restantes of ["4", "3", "2", "1", "0"]) {
    const r = await connexion();
    expect(r.statusCode).toBe(401);
    expect(r.headers).toMatchObject({ "ratelimit-limit": "5", "ratelimit-remaining": restantes });
  }

  t = 20_000;
  const refus = await connexion();
  expect(refus.statusCode).toBe(429);
  expect(refus.headers["content-type"]).toContain("application/problem+json");
  expect(refus.headers).toMatchObject({ "retry-after": "40", "ratelimit-limit": "5", "ratelimit-remaining": "0" });
  expect(refus.json()).toMatchObject({ type: "https://exemple.fr/problemes/trop-de-requetes", status: 429, instance: "/auth/connexion" });

  expect((await connexion("10.0.0.2")).statusCode).toBe(401); // une autre adresse n'est pas touchée
  t = 60_000;
  expect((await connexion()).statusCode).toBe(401);
});

it("les autres routes ne sont pas limitées", async () => {
  const app = await appDeTest(new LimiteurDebitMemoire(0, 60_000));
  for (const url of ["/sante", "/docs/json", "/.well-known/jwks.json"]) {
    const r = await app.inject(url);
    expect(r.statusCode).toBe(200);
    expect(r.headers).not.toHaveProperty("ratelimit-limit");
  }
});
