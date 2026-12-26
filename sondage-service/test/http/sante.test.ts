import { describe, expect, it } from "vitest";
import { construireApp } from "../../src/infrastructure/http/app";
import { verificateurDeTest } from "./jetons-de-test";
import { limiteurDeTest } from "./limiteur-de-test";

const casUsageFactice = {
  executer: async (): Promise<never> => {
    throw new Error("Cette méthode ne devrait pas être appelée dans ce test");
  },
};

const appFactice = () =>
  construireApp(casUsageFactice, verificateurDeTest, casUsageFactice, casUsageFactice, casUsageFactice, casUsageFactice, casUsageFactice, limiteurDeTest());

describe("API", () => {
  it("GET /sante répond 200", async () => {
    const app = await appFactice();
    const r = await app.inject({ method: "GET", url: "/sante" });
    expect(r.json()).toEqual({ statut: "ok" });
  });

  it("sert le contrat OpenAPI", async () => {
    const app = await appFactice();
    expect((await app.inject({ method: "GET", url: "/docs/json" })).json().openapi).toBe("3.1.0");
  });
});
