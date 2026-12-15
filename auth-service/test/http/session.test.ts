import type { FastifyInstance } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { appDeTest } from "./app-de-test";

const ADA = { email: "ada@exemple.fr", motDePasse: "correct horse battery" };
const PROBLEMES = "https://exemple.fr/problemes/";

describe("Rafraîchissement et déconnexion", () => {
  let app: FastifyInstance;
  let refreshToken: string;
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, payload });
  const rafraichir = (jeton: string) => post("/auth/rafraichissement", { refreshToken: jeton });

  beforeEach(async () => {
    app = await appDeTest();
    await post("/auth/inscription", ADA);
    refreshToken = (await post("/auth/connexion", ADA)).json().refreshToken;
  });

  it("rafraîchit, puis refuse l'ancien jeton et toute sa famille", async () => {
    const r = await rafraichir(refreshToken);
    expect(r.statusCode).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");

    const reutilise = await rafraichir(refreshToken);
    expect(reutilise.statusCode).toBe(401);
    expect(reutilise.json().type).toBe(`${PROBLEMES}reutilisation-detectee`);

    const legitime = await rafraichir(r.json().refreshToken);
    expect(legitime.statusCode).toBe(401);
    expect(legitime.json().type).toBe(`${PROBLEMES}refresh-invalide`);
  });

  it("204 à la déconnexion, puis refuse le refresh token", async () => {
    expect((await post("/auth/deconnexion", { refreshToken })).statusCode).toBe(204);
    expect((await rafraichir(refreshToken)).statusCode).toBe(401);
  });

  it("400 sans refresh token", async () => {
    expect((await post("/auth/rafraichissement", {})).statusCode).toBe(400);
    expect((await post("/auth/deconnexion", {})).statusCode).toBe(400);
  });
});
