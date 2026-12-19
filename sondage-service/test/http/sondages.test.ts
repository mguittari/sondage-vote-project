import { CodecCurseurSondageBase64 } from "../../src/infrastructure/systeme/codec-curseur-sondage-base64";
import { CloturerSondage } from "../../src/application/cloturer-sondage";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { describe, expect, it } from "vitest";
import { ConsulterResultatsSondage } from "../../src/application/consulter-resultats-sondage";
import { ConsulterSondage } from "../../src/application/consulter-sondage";
import { CreerSondage } from "../../src/application/creer-sondage";
import { ListerSondages } from "../../src/application/lister-sondages";
import { Voter } from "../../src/application/voter";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage } from "../../src/domain/sondage";
import { construireApp } from "../../src/infrastructure/http/app";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { bearer, jeton, verificateurDeTest } from "./jetons-de-test";
import { limiteurDeTest } from "./limiteur-de-test";

const maintenant = new Date("2026-12-14T12:00:00Z");
const idSondage = "11111111-1111-4111-8111-111111111111";
const idSondageCree = "33333333-3333-4333-8333-333333333333";
const idVote = "22222222-2222-4222-8222-222222222222";

function sondageDeTest(): Sondage {
  return Sondage.creer({
    id: idSondage,
    question: "Où organiser la réunion ?",
    options: ["Aix", "Toulon"],
    mode: "unique",
    periode: new PeriodeSondage(
      new Date("2026-01-01T00:00:00Z"),
      new Date("2027-12-31T23:59:59Z"),
    ),
    associationId: "association-1",
    createurId: "createur-1",
  });
}

async function contexte(avecVote = false) {
  const sondages = new SondageRepositoryMemoire();
  const sondage = sondageDeTest();
  if (avecVote) sondage.voter("vote-existant", "membre-existant", ["Aix"], maintenant);
  await sondages.enregistrer(sondage);

  const creerSondage = new CreerSondage(
    { existe: async () => true },
    sondages,
    { nouveau: () => idSondageCree },
    new PublieurEvenementsMemoire(),
    { maintenant: () => maintenant },
  );
  const consulterSondage = new ConsulterSondage(sondages);
  const listerSondages = new ListerSondages(sondages, new CodecCurseurSondageBase64());
  const consulterResultats = new ConsulterResultatsSondage(sondages);
  const voter = new Voter(
    sondages,
    { appartientA: async () => true },
    { nouveau: () => idVote },
    { maintenant: () => maintenant },
  );
  const cloturerSondage = new CloturerSondage(sondages, new PublieurEvenementsMemoire(),
    { nouveau: () => "44444444-4444-4444-8444-444444444444" }, { maintenant: () => maintenant });

  const app = await construireApp(
    creerSondage,
    verificateurDeTest,
    consulterSondage,
    listerSondages,
    consulterResultats,
    voter,
    cloturerSondage,
    limiteurDeTest(),
  );
  return { app, sondages, headers: bearer(await jeton({ sub: "membre-1" })) };
}

describe("routes HTTP des sondages", () => {
  it("GET /sondages permet de reprendre la pagination avec un curseur existant", async () => {
    const { app, sondages, headers } = await contexte();
    const premier = sondageDeTest();
    await sondages.enregistrer(Sondage.creer({
      id: idSondageCree,
      question: premier.question,
      options: [...premier.options],
      mode: premier.mode,
      periode: premier.periode,
      associationId: premier.associationId,
      createurId: premier.createurId,
    }));
    try {
      const premierePage = await app.inject({
        method: "GET",
        url: "/sondages?associationId=association-1&limite=1",
        headers,
      });
      expect(premierePage.statusCode).toBe(200);
      const page = premierePage.json();
      expect(page.sondages).toHaveLength(1);
      const curseurExistant = Buffer.from(JSON.stringify({
        debut: page.sondages[0].periode.debut,
        id: page.sondages[0].id,
      })).toString("base64url");
      expect(page.prochainCurseur).toBe(curseurExistant);

      const suite = await app.inject({
        method: "GET",
        url: `/sondages?associationId=association-1&limite=1&curseur=${curseurExistant}`,
        headers,
      });
      expect(suite.statusCode).toBe(200);
      expect(suite.json().sondages).toHaveLength(1);
      expect(suite.json().sondages[0].id).not.toBe(page.sondages[0].id);
      expect(suite.json().prochainCurseur).toBeNull();
    } finally {
      await app.close();
    }
  });

  it.each([
    "!invalide",
    "e30",
    Buffer.from(JSON.stringify({ debut: "invalide", id: idSondage })).toString("base64url"),
    Buffer.from(JSON.stringify({ debut: maintenant.toISOString(), id: "invalide" })).toString("base64url"),
  ])("GET /sondages rejette le curseur invalide %s", async curseur => {
    const { app, headers } = await contexte();
    try {
      const reponse = await app.inject({
        method: "GET",
        url: `/sondages?associationId=association-1&curseur=${encodeURIComponent(curseur)}`,
        headers,
      });
      expect(reponse.statusCode).toBe(400);
      expect(reponse.json().detail).toBe("Le paramètre curseur est invalide");
    } finally {
      await app.close();
    }
  });

  it("POST /sondages crée un sondage et renvoie sa représentation JSON", async () => {
    const { app, headers } = await contexte();
    const reponse = await app.inject({
      method: "POST",
      url: "/sondages",
      headers,
      payload: {
        question: "Où organiser la réunion ?",
        options: ["Aix", "Toulon"],
        mode: "unique",
        periode: {
          debut: "2026-01-01T00:00:00Z",
          fin: "2027-12-31T23:59:59Z",
        },
        associationId: "association-1",
      },
    });

    expect(reponse.statusCode).toBe(201);
    expect(reponse.json()).toMatchObject({
      id: idSondageCree,
      question: "Où organiser la réunion ?",
      options: ["Aix", "Toulon"],
      associationId: "association-1",
    });
    expect(reponse.headers.location).toBe(`/sondages/${idSondageCree}`);
    expect(reponse.json()).not.toHaveProperty("votes");
    await app.close();
  });

  it("GET /sondages liste les sondages de l'association", async () => {
    const { app, headers } = await contexte();
    const reponse = await app.inject({
      method: "GET",
      url: "/sondages?associationId=association-1",
      headers,
    });

    expect(reponse.statusCode).toBe(200);
    expect(reponse.json().sondages).toHaveLength(1);
    expect(reponse.json().sondages[0]).toMatchObject({
      id: idSondage,
      question: "Où organiser la réunion ?",
    });
    await app.close();
  });

  it("GET /sondages/:id renvoie le sondage", async () => {
    const { app, headers } = await contexte();
    const reponse = await app.inject({ method: "GET", url: `/sondages/${idSondage}`, headers });

    expect(reponse.statusCode).toBe(200);
    expect(reponse.json()).toMatchObject({
      id: idSondage,
      question: "Où organiser la réunion ?",
      options: ["Aix", "Toulon"],
    });
    expect(reponse.json()).not.toHaveProperty("votes");
    await app.close();
  });

  it("POST /sondages/:id/votes enregistre et renvoie le vote", async () => {
    const { app, headers } = await contexte();
    const reponse = await app.inject({
      method: "POST",
      url: `/sondages/${idSondage}/votes`,
      headers,
      payload: { options: ["Aix"] },
    });

    expect(reponse.statusCode).toBe(201);
    expect(reponse.headers.location).toBe(`/sondages/${idSondage}/votes/${idVote}`);
    expect(reponse.json()).toEqual({
      id: idVote,
      votantId: "membre-1",
      options: ["Aix"],
      le: maintenant.toISOString(),
    });
    await app.close();
  });

  it("GET /sondages/:id/resultats renvoie le décompte des votes", async () => {
    const { app, headers } = await contexte(true);
    const reponse = await app.inject({
      method: "GET",
      url: `/sondages/${idSondage}/resultats`,
      headers,
    });

    expect(reponse.statusCode).toBe(200);
    expect(reponse.json()).toEqual({
      sondageId: idSondage,
      nombreVotes: 1,
      options: [
        { option: "Aix", nombreChoix: 1 },
        { option: "Toulon", nombreChoix: 0 },
      ],
    });
    await app.close();
  });
});
