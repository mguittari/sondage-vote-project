import { describe, expect, it } from "vitest";
import { construireApp } from "../../src/infrastructure/http/app";

const creerSondageFactice = {
  executer: async () => {
    throw new Error("Cette méthode ne devrait pas être appelée dans ce test");
  },
};

describe("API", () => {
  it("GET /sante répond 200", async () => {
    const app = await construireApp(creerSondageFactice);
    const r = await app.inject({ method: "GET", url: "/sante" });
    expect(r.json()).toEqual({ statut: "ok" });
  });

  it("sert le contrat OpenAPI", async () => {
    const app = await construireApp(creerSondageFactice);
    expect((await app.inject({ method: "GET", url: "/docs/json" })).json().openapi).toBe("3.1.0");
  });
});
