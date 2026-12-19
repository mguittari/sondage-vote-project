// Cache HTTP de GET /sondages/{id}/resultats : ETag, Cache-Control, revalidation et 304.
import { describe, expect, it } from "vitest";
import { ConsulterResultatsSondage } from "../../src/application/consulter-resultats-sondage";
import { Voter } from "../../src/application/voter";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage } from "../../src/domain/sondage";
import { construireApp } from "../../src/infrastructure/http/app";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { bearer, jeton, verificateurDeTest } from "./jetons-de-test";
import { limiteurDeTest } from "./limiteur-de-test";

const idSondage = "11111111-1111-4111-8111-111111111111";
const url = `/sondages/${idSondage}/resultats`;
const maintenant = new Date("2026-12-14T12:00:00Z");
const inutilise = { executer: async (): Promise<never> => { throw new Error("non appelé"); } };

async function contexte() {
  const sondages = new SondageRepositoryMemoire();
  await sondages.enregistrer(Sondage.creer({
    id: idSondage, question: "Où organiser la réunion ?", options: ["Aix", "Toulon"], mode: "unique",
    periode: new PeriodeSondage(new Date("2026-12-01T00:00:00Z"), new Date("2027-01-31T00:00:00Z")),
    associationId: "association-1", createurId: "createur-1",
  }));
  let n = 0;
  const ids = { nouveau: () => `22222222-2222-4222-8222-${String(++n).padStart(12, "0")}` };
  const app = await construireApp(
    inutilise, verificateurDeTest, inutilise, inutilise, new ConsulterResultatsSondage(sondages),
    new Voter(sondages, { appartientA: async () => true }, ids, { maintenant: () => maintenant }),
    inutilise,
    limiteurDeTest(),
  );
  const headers = bearer(await jeton({ sub: "membre-1" }));
  const lire = (ifNoneMatch?: string) => app.inject({
    method: "GET", url, headers: ifNoneMatch ? { ...headers, "if-none-match": ifNoneMatch } : headers,
  });
  return { app, headers, lire };
}

describe("GET /sondages/{id}/resultats : cache HTTP", () => {
  it("200 avec un ETag et Cache-Control: no-cache", async () => {
    const { lire } = await contexte();

    const r = await lire();

    expect(r.statusCode).toBe(200);
    expect(r.headers.etag).toMatch(/^"[\w-]+"$/);
    expect(r.headers["cache-control"]).toBe("no-cache");
    expect(r.headers["content-type"]).toContain("application/json");
    expect(r.json()).toEqual({
      sondageId: idSondage, nombreVotes: 0,
      options: [{ option: "Aix", nombreChoix: 0 }, { option: "Toulon", nombreChoix: 0 }],
    });
  });

  it("même contenu, même ETag", async () => {
    const { lire } = await contexte();
    expect((await lire()).headers.etag).toBe((await lire()).headers.etag);
  });

  it("If-None-Match avec l'ETag courant : 304 sans corps", async () => {
    const { lire } = await contexte();
    const etag = (await lire()).headers.etag as string;

    const r = await lire(etag);

    expect(r.statusCode).toBe(304);
    expect(r.body).toBe("");
    expect(r.headers.etag).toBe(etag);
  });

  it("accepte la forme faible W/ et une liste d'ETags", async () => {
    const { lire } = await contexte();
    const etag = (await lire()).headers.etag as string;

    expect((await lire(`W/${etag}`)).statusCode).toBe(304);
    expect((await lire(`"autre", ${etag}`)).statusCode).toBe(304);
  });

  it("ETag ancien après un vote : 200 avec la nouvelle valeur et un nouvel ETag", async () => {
    const { app, headers, lire } = await contexte();
    const ancien = (await lire()).headers.etag as string;

    const vote = await app.inject({
      method: "POST", url: `/sondages/${idSondage}/votes`, headers, payload: { options: ["Aix"] },
    });
    expect(vote.statusCode).toBe(201);

    const r = await lire(ancien);
    expect(r.statusCode).toBe(200);
    expect(r.json().nombreVotes).toBe(1);
    expect(r.headers.etag).not.toBe(ancien);
  });

  it("un sondage inconnu reste un 404 Problem Details, sans ETag", async () => {
    const { app, headers } = await contexte();
    const r = await app.inject({
      method: "GET", url: "/sondages/33333333-3333-4333-8333-333333333333/resultats", headers,
    });
    expect(r.statusCode).toBe(404);
    expect(r.headers.etag).toBeUndefined();
  });
});
