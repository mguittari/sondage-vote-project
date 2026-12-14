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

const maintenant = new Date("2026-12-14T12:00:00Z");

function sondageDeTest(): Sondage {
  return Sondage.creer({
    id: "sondage-1",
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
    { nouveau: () => "sondage-cree" },
  );
  const consulterSondage = new ConsulterSondage(sondages);
  const listerSondages = new ListerSondages(sondages);
  const consulterResultats = new ConsulterResultatsSondage(sondages);
  const voter = new Voter(
    sondages,
    { appartientA: async () => true },
    { nouveau: () => "vote-cree" },
    { maintenant: () => maintenant },
  );

  const app = await construireApp(
    creerSondage,
    consulterSondage,
    listerSondages,
    consulterResultats,
    voter,
  );
  return { app };
}

describe("routes HTTP des sondages", () => {
  it("POST /sondages crée un sondage et renvoie sa représentation JSON", async () => {
    const { app } = await contexte();
    const reponse = await app.inject({
      method: "POST",
      url: "/sondages",
      payload: {
        question: "Où organiser la réunion ?",
        options: ["Aix", "Toulon"],
        mode: "unique",
        periode: {
          debut: "2026-01-01T00:00:00Z",
          fin: "2027-12-31T23:59:59Z",
        },
        associationId: "association-1",
        createurId: "createur-1",
      },
    });

    expect(reponse.statusCode).toBe(201);
    expect(reponse.json()).toMatchObject({
      id: "sondage-cree",
      question: "Où organiser la réunion ?",
      options: ["Aix", "Toulon"],
      associationId: "association-1",
    });
    expect(reponse.headers.location).toBe("/sondages/sondage-cree");
    expect(reponse.json()).not.toHaveProperty("votes");
    await app.close();
  });

  it("GET /sondages liste les sondages de l'association", async () => {
    const { app } = await contexte();
    const reponse = await app.inject({
      method: "GET",
      url: "/sondages?associationId=association-1",
    });

    expect(reponse.statusCode).toBe(200);
    expect(reponse.json().sondages).toHaveLength(1);
    expect(reponse.json().sondages[0]).toMatchObject({
      id: "sondage-1",
      question: "Où organiser la réunion ?",
    });
    await app.close();
  });

  it("GET /sondages/:id renvoie le sondage", async () => {
    const { app } = await contexte();
    const reponse = await app.inject({ method: "GET", url: "/sondages/sondage-1" });

    expect(reponse.statusCode).toBe(200);
    expect(reponse.json()).toMatchObject({
      id: "sondage-1",
      question: "Où organiser la réunion ?",
      options: ["Aix", "Toulon"],
    });
    expect(reponse.json()).not.toHaveProperty("votes");
    await app.close();
  });

  it("POST /sondages/:id/votes enregistre et renvoie le vote", async () => {
    const { app } = await contexte();
    const reponse = await app.inject({
      method: "POST",
      url: "/sondages/sondage-1/votes",
      payload: { votantId: "membre-1", options: ["Aix"] },
    });

    expect(reponse.statusCode).toBe(201);
    expect(reponse.headers.location).toBe("/sondages/sondage-1/votes/vote-cree");
    expect(reponse.json()).toEqual({
      id: "vote-cree",
      votantId: "membre-1",
      options: ["Aix"],
      le: maintenant.toISOString(),
    });
    await app.close();
  });

  it("GET /sondages/:id/resultats renvoie le décompte des votes", async () => {
    const { app } = await contexte(true);
    const reponse = await app.inject({
      method: "GET",
      url: "/sondages/sondage-1/resultats",
    });

    expect(reponse.statusCode).toBe(200);
    expect(reponse.json()).toEqual({
      sondageId: "sondage-1",
      nombreVotes: 1,
      options: [
        { option: "Aix", nombreChoix: 1 },
        { option: "Toulon", nombreChoix: 0 },
      ],
    });
    await app.close();
  });
});
