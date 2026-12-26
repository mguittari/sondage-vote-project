// Matrice des erreurs HTTP : chaque cas vérifie le statut, le Content-Type et le `type` du problème.
// Sans base : repository en mémoire, horloge et identifiants fixes.
import type { LightMyRequestResponse } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { ConsulterResultatsSondage } from "../../src/application/consulter-resultats-sondage";
import { ConsulterSondage } from "../../src/application/consulter-sondage";
import { CreerSondage } from "../../src/application/creer-sondage";
import { ListerSondages } from "../../src/application/lister-sondages";
import type { SondageRepository } from "../../src/application/ports";
import { Voter } from "../../src/application/voter";
import { CloturerSondage } from "../../src/application/cloturer-sondage";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage } from "../../src/domain/sondage";
import { construireApp } from "../../src/infrastructure/http/app";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { CodecCurseurSondageBase64 } from "../../src/infrastructure/systeme/codec-curseur-sondage-base64";
import { bearer, jeton, verificateurDeTest } from "./jetons-de-test";
import { limiteurDeTest } from "./limiteur-de-test";

const TYPE = "https://exemple.fr/problemes/";
const maintenant = new Date("2026-12-14T12:00:00Z");
const idOuvert = "11111111-1111-4111-8111-111111111111";
const idFerme = "22222222-2222-4222-8222-222222222222";
const idInconnu = "99999999-9999-4999-8999-999999999999";

const corpsValide = {
  question: "Où organiser la réunion ?",
  options: ["Aix", "Toulon"],
  mode: "unique",
  periode: { debut: "2026-12-01T00:00:00Z", fin: "2027-01-31T00:00:00Z" },
  associationId: "association-1",
};

// Jeton valide : cette matrice porte sur les erreurs qui suivent l'authentification.
const headers = bearer(await jeton({ sub: "membre-1" }));

function unSondage(id: string, debut: string, fin: string): Sondage {
  return Sondage.creer({
    id,
    question: "Où organiser la réunion ?",
    options: ["Aix", "Toulon"],
    mode: "unique",
    periode: new PeriodeSondage(new Date(debut), new Date(fin)),
    associationId: "association-1",
    createurId: "createur-1",
  });
}

async function appAvec(sondages: SondageRepository) {
  let n = 0;
  const ids = { nouveau: () => `33333333-3333-4333-8333-${String(++n).padStart(12, "0")}` };
  return construireApp(
    new CreerSondage({ existe: async () => true }, sondages, ids,
      new PublieurEvenementsMemoire(), { maintenant: () => maintenant }),
    verificateurDeTest,
    new ConsulterSondage(sondages),
    new ListerSondages(sondages, new CodecCurseurSondageBase64()),
    new ConsulterResultatsSondage(sondages),
    new Voter(sondages, { appartientA: async () => true }, ids, { maintenant: () => maintenant }),
    new CloturerSondage(sondages, new PublieurEvenementsMemoire(), { nouveau: () => "evenement-1" }, { maintenant: () => maintenant }),
    limiteurDeTest(),
  );
}

async function appDeTest() {
  const sondages = new SondageRepositoryMemoire();
  await sondages.enregistrer(unSondage(idOuvert, "2026-12-01T00:00:00Z", "2027-01-31T00:00:00Z"));
  await sondages.enregistrer(unSondage(idFerme, "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"));
  return appAvec(sondages);
}

// Les trois vérifications communes à toutes les erreurs.
function verifierProbleme(r: LightMyRequestResponse, status: number, code: string) {
  expect(r.statusCode).toBe(status);
  expect(r.headers["content-type"]).toContain("application/problem+json");
  const corps = r.json();
  expect(corps).toMatchObject({ type: TYPE + code, status, instance: expect.any(String) });
  expect(corps.title).toEqual(expect.any(String));
  return corps;
}

describe("matrice des erreurs HTTP", () => {
  describe("400 : la forme de la requête est invalide", () => {
    it("refuse un corps mal typé avec le détail par champ", async () => {
      const app = await appDeTest();
      const r = await app.inject({
        method: "POST",
        url: "/sondages",
        headers,
        payload: { ...corpsValide, question: "", associationId: 42, couleur: "rouge" },
      });

      const corps = verifierProbleme(r, 400, "entree-invalide");
      const champs = corps.erreurs.map((e: { champ: string }) => e.champ);
      expect(champs).toEqual(expect.arrayContaining(["question", "associationId", "couleur"]));
      for (const e of corps.erreurs) expect(e.message).toEqual(expect.any(String));
    });

    it("refuse une limite envoyée comme texte non numérique", async () => {
      const app = await appDeTest();
      const r = await app.inject({ method: "GET", url: "/sondages?associationId=association-1&limite=dix", headers });
      const corps = verifierProbleme(r, 400, "entree-invalide");
      expect(corps.erreurs).toEqual([{ champ: "limite", message: expect.any(String) }]);
    });

    it("refuse un identifiant qui n'est pas un UUID", async () => {
      const app = await appDeTest();
      const r = await app.inject({ method: "GET", url: "/sondages/pas-un-uuid", headers });
      const corps = verifierProbleme(r, 400, "entree-invalide");
      expect(corps.erreurs).toEqual([{ champ: "id", message: expect.any(String) }]);
    });

    it("refuse un JSON mal formé", async () => {
      const app = await appDeTest();
      const r = await app.inject({
        method: "POST",
        url: "/sondages",
        headers: { ...headers, "content-type": "application/json" },
        payload: '{"question": "Où ?",',
      });
      verifierProbleme(r, 400, "requete-invalide");
    });
  });

  describe("404 : la ressource n'existe pas", () => {
    it("pour un sondage inconnu", async () => {
      const app = await appDeTest();
      const r = await app.inject({ method: "GET", url: `/sondages/${idInconnu}`, headers });
      verifierProbleme(r, 404, "sondage-introuvable");
    });

    it("pour un vote sur un sondage inconnu", async () => {
      const app = await appDeTest();
      const r = await app.inject({
        method: "POST",
        url: `/sondages/${idInconnu}/votes`,
        headers,
        payload: { options: ["Aix"] },
      });
      verifierProbleme(r, 404, "sondage-introuvable");
    });

    it("pour une route inconnue", async () => {
      const app = await appDeTest();
      const r = await app.inject({ method: "GET", url: "/inconnue", headers });
      verifierProbleme(r, 404, "route-inconnue");
    });
  });

  describe("409 : l'état du sondage empêche une demande valable", () => {
    it("quand le votant a déjà voté", async () => {
      const app = await appDeTest();
      const vote = { method: "POST" as const, url: `/sondages/${idOuvert}/votes`, headers };
      expect((await app.inject({ ...vote, payload: { options: ["Aix"] } })).statusCode).toBe(201);

      const r = await app.inject({ ...vote, payload: { options: ["Toulon"] } });
      verifierProbleme(r, 409, "deja-vote");
    });

    it("quand le sondage est fermé", async () => {
      const app = await appDeTest();
      const r = await app.inject({
        method: "POST",
        url: `/sondages/${idFerme}/votes`,
        headers,
        payload: { options: ["Aix"] },
      });
      verifierProbleme(r, 409, "sondage-hors-periode");
    });
  });

  describe("422 : la requête est bien formée mais enfreint une règle métier", () => {
    it("pour une option inconnue", async () => {
      const app = await appDeTest();
      const r = await app.inject({
        method: "POST",
        url: `/sondages/${idOuvert}/votes`,
        headers,
        payload: { options: ["Marseille"] },
      });
      verifierProbleme(r, 422, "option-inconnue");
    });

    it("pour une période dont le début suit la fin", async () => {
      const app = await appDeTest();
      const r = await app.inject({
        method: "POST",
        url: "/sondages",
        headers,
        payload: { ...corpsValide, periode: { debut: "2027-01-31T00:00:00Z", fin: "2026-12-01T00:00:00Z" } },
      });
      verifierProbleme(r, 422, "periode-invalide");
    });

    it("pour une seule option", async () => {
      const app = await appDeTest();
      const r = await app.inject({ method: "POST", url: "/sondages", headers, payload: { ...corpsValide, options: ["Aix"] } });
      verifierProbleme(r, 422, "options-insuffisantes");
    });
  });

  describe("500 : erreur inattendue", () => {
    it("répond sans aucun détail interne et journalise la trace", async () => {
      const panne = new Error("connect ECONNREFUSED postgres://app:secret@db:5432/sondage");
      const repositoryEnPanne: SondageRepository = {
        trouverParId: async () => { throw panne; },
        listerParAssociation: async () => { throw panne; },
        enregistrer: async () => { throw panne; },
      };
      const app = await appAvec(repositoryEnPanne);
      const log = vi.spyOn(app.log, "error");

      const r = await app.inject({ method: "GET", url: `/sondages/${idOuvert}`, headers });

      verifierProbleme(r, 500, "erreur-interne");
      expect(r.json()).toEqual({
        type: `${TYPE}erreur-interne`,
        title: "Erreur interne",
        status: 500,
        instance: `/sondages/${idOuvert}`,
      });
      expect(r.body).not.toMatch(/ECONNREFUSED|secret|postgres|stack|\.ts/);
      expect(log).toHaveBeenCalledWith({ err: panne }, expect.any(String));
    });
  });
});
