// Clôture anticipée d'un sondage par HTTP : autorisation, effet sur les votes, erreurs.
import { describe, expect, it } from "vitest";
import { CloturerSondage } from "../../src/application/cloturer-sondage";
import { ConsulterSondage } from "../../src/application/consulter-sondage";
import { Voter } from "../../src/application/voter";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage } from "../../src/domain/sondage";
import { construireApp } from "../../src/infrastructure/http/app";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { bearer, jeton, verificateurDeTest } from "./jetons-de-test";
import { limiteurDeTest } from "./limiteur-de-test";

const TYPE = "https://exemple.fr/problemes/";
const maintenant = new Date("2026-12-14T12:00:00Z");
const idSondage = "11111111-1111-4111-8111-111111111111";
const url = `/sondages/${idSondage}/cloture`;

const inutilise = { executer: async (): Promise<never> => { throw new Error("non appelé"); } };

async function contexte() {
  const sondages = new SondageRepositoryMemoire();
  await sondages.enregistrer(Sondage.creer({
    id: idSondage,
    question: "Où organiser la réunion ?",
    options: ["Aix", "Toulon"],
    mode: "unique",
    periode: new PeriodeSondage(new Date("2026-12-01T00:00:00Z"), new Date("2027-01-31T00:00:00Z")),
    associationId: "association-1",
    createurId: "createur-1",
  }));
  const horloge = { maintenant: () => maintenant };
  let n = 0;
  const ids = { nouveau: () => `22222222-2222-4222-8222-${String(++n).padStart(12, "0")}` };
  const app = await construireApp(
    inutilise, verificateurDeTest, new ConsulterSondage(sondages), inutilise, inutilise,
    new Voter(sondages, { appartientA: async () => true }, ids, horloge),
    new CloturerSondage(sondages, new PublieurEvenementsMemoire(), { nouveau: () => "evenement-1" }, horloge),
    limiteurDeTest(),
  );
  return { app, sondages };
}

const createur = () => jeton({ sub: "createur-1", role: "membre" });

describe("POST /sondages/{id}/cloture", () => {
  it("le créateur clôture son sondage : 200 et date de clôture dans la représentation", async () => {
    const { app } = await contexte();

    const r = await app.inject({ method: "POST", url, headers: bearer(await createur()) });

    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: idSondage, closLe: maintenant.toISOString() });
  });

  it("la consultation montre ensuite le sondage clos", async () => {
    const { app } = await contexte();
    const headers = bearer(await createur());
    await app.inject({ method: "POST", url, headers });

    const r = await app.inject({ method: "GET", url: `/sondages/${idSondage}`, headers: bearer(await jeton()) });
    expect(r.json().closLe).toBe(maintenant.toISOString());
  });

  it("un admin qui n'est pas le créateur peut clôturer", async () => {
    const { app } = await contexte();
    const r = await app.inject({ method: "POST", url, headers: bearer(await jeton({ sub: "admin-2", role: "admin" })) });
    expect(r.statusCode).toBe(200);
  });

  it("refuse un vote après la clôture : 409 sondage-clos", async () => {
    const { app } = await contexte();
    await app.inject({ method: "POST", url, headers: bearer(await createur()) });

    const r = await app.inject({
      method: "POST",
      url: `/sondages/${idSondage}/votes`,
      headers: bearer(await jeton({ sub: "membre-1", role: "membre" })),
      payload: { options: ["Aix"] },
    });

    expect(r.statusCode).toBe(409);
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json().type).toBe(`${TYPE}sondage-clos`);
  });

  it("refuse un membre qui n'est pas le créateur : 403, sans clôturer", async () => {
    const { app, sondages } = await contexte();

    const r = await app.inject({ method: "POST", url, headers: bearer(await jeton({ sub: "membre-2", role: "membre" })) });

    expect(r.statusCode).toBe(403);
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json().type).toBe(`${TYPE}cloture-reservee`);
    expect((await sondages.trouverParId(idSondage))?.estClos).toBe(false);
  });

  it("refuse une seconde clôture : 409 sondage-deja-clos", async () => {
    const { app } = await contexte();
    const headers = bearer(await createur());
    await app.inject({ method: "POST", url, headers });

    const r = await app.inject({ method: "POST", url, headers });
    expect(r.statusCode).toBe(409);
    expect(r.json().type).toBe(`${TYPE}sondage-deja-clos`);
  });

  it("404 pour un sondage inconnu, 400 pour un id qui n'est pas un UUID", async () => {
    const { app } = await contexte();
    const headers = bearer(await createur());

    const inconnu = await app.inject({ method: "POST", url: "/sondages/99999999-9999-4999-8999-999999999999/cloture", headers });
    expect(inconnu.statusCode).toBe(404);

    const malForme = await app.inject({ method: "POST", url: "/sondages/abc/cloture", headers });
    expect(malForme.statusCode).toBe(400);
  });

  it("401 sans jeton", async () => {
    const { app } = await contexte();
    const r = await app.inject({ method: "POST", url });
    expect(r.statusCode).toBe(401);
    expect(r.headers["www-authenticate"]).toBe("Bearer");
  });
});
