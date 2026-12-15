import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ConflitDEcriture } from "../../src/application/erreurs";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage, SondageHorsPeriode } from "../../src/domain/sondage";
import { SondageRepositoryPostgres } from "../../src/infrastructure/postgres/sondage-repository-postgres";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://app:app@localhost:5432/sondage",
});
const repository = new SondageRepositoryPostgres(pool);
const pendant = new Date("2026-12-05T10:00:00Z");
const plusTard = new Date("2026-12-05T11:00:00Z");

function unSondage(): Sondage {
  return Sondage.creer({
    id: randomUUID(),
    question: "Où se réunir ?",
    options: ["Aix", "Toulon", "Nice"],
    mode: "multiple",
    periode: new PeriodeSondage(
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-10T00:00:00Z"),
    ),
    associationId: "association-1",
    createurId: "createur-1",
  });
}

function unSondageQuiCommence(debut: string, associationId = "association-1"): Sondage {
  return Sondage.creer({
    id: randomUUID(),
    question: `Sondage du ${debut}`,
    options: ["Oui", "Non"],
    mode: "unique",
    periode: new PeriodeSondage(new Date(debut), new Date("2027-01-01T00:00:00Z")),
    associationId,
    createurId: "createur-1",
  });
}

beforeEach(async () => {
  await pool.query("TRUNCATE sondages CASCADE");
});

afterAll(async () => {
  await pool.end();
});

describe("SondageRepositoryPostgres", () => {
  it("renvoie null pour un id inconnu", async () => {
    expect(await repository.trouverParId(randomUUID())).toBeNull();
  });

  it("renvoie null pour un id qui n'est pas un UUID", async () => {
    expect(await repository.trouverParId("pas-un-uuid")).toBeNull();
  });

  it("relit un sondage enregistré, avec ses options et ses votes dans l'ordre", async () => {
    const sondage = unSondage();
    sondage.voter(randomUUID(), "membre-1", ["Nice", "Aix"], pendant);
    await repository.enregistrer(sondage);

    const charge = await repository.trouverParId(sondage.id);

    expect(charge).not.toBeNull();
    expect(charge).not.toBe(sondage);
    expect(charge!.question).toBe("Où se réunir ?");
    expect(charge!.mode).toBe("multiple");
    expect(charge!.options).toEqual(["Aix", "Toulon", "Nice"]);
    expect(charge!.periode.dateDebut).toEqual(sondage.periode.dateDebut);
    expect(charge!.periode.dateFin).toEqual(sondage.periode.dateFin);
    expect(charge!.votes).toHaveLength(1);
    expect(charge!.votes[0].votantId).toBe("membre-1");
    expect(charge!.votes[0].options).toEqual(["Nice", "Aix"]);
    expect(charge!.votes[0].le).toEqual(pendant);
  });

  it("enchaîne deux enregistrements sur le même objet", async () => {
    const sondage = unSondage();
    await repository.enregistrer(sondage);

    sondage.voter(randomUUID(), "membre-1", ["Aix"], pendant);
    await repository.enregistrer(sondage);
    sondage.voter(randomUUID(), "membre-2", ["Toulon"], plusTard);
    await repository.enregistrer(sondage);

    const charge = await repository.trouverParId(sondage.id);
    expect(charge!.votes.map((v) => v.votantId)).toEqual(["membre-1", "membre-2"]);
  });

  it("refuse une écriture concurrente faite à partir d'une copie périmée", async () => {
    const sondage = unSondage();
    await repository.enregistrer(sondage);

    const a = (await repository.trouverParId(sondage.id))!;
    const b = (await repository.trouverParId(sondage.id))!;
    a.voter(randomUUID(), "membre-a", ["Aix"], pendant);
    b.voter(randomUUID(), "membre-b", ["Toulon"], pendant);

    await repository.enregistrer(a);
    await expect(repository.enregistrer(b)).rejects.toBeInstanceOf(ConflitDEcriture);

    const charge = await repository.trouverParId(sondage.id);
    expect(charge!.votes.map((v) => v.votantId)).toEqual(["membre-a"]);
  });

  it("ne garde qu'un vote quand le même votant vote deux fois en parallèle", async () => {
    const sondage = unSondage();
    await repository.enregistrer(sondage);

    const a = (await repository.trouverParId(sondage.id))!;
    const b = (await repository.trouverParId(sondage.id))!;
    a.voter(randomUUID(), "membre-1", ["Aix"], pendant);
    b.voter(randomUUID(), "membre-1", ["Toulon"], pendant);

    const resultats = await Promise.allSettled([repository.enregistrer(a), repository.enregistrer(b)]);

    const reussis = resultats.filter((r) => r.status === "fulfilled");
    const echecs = resultats.filter((r) => r.status === "rejected");
    expect(reussis).toHaveLength(1);
    expect(echecs).toHaveLength(1);
    expect((echecs[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflitDEcriture);

    const charge = await repository.trouverParId(sondage.id);
    expect(charge!.votes).toHaveLength(1);
  });

  it("liste les sondages d'une association, par début puis id décroissants", async () => {
    const ancien = unSondageQuiCommence("2026-11-01T00:00:00Z");
    const recentA = unSondageQuiCommence("2026-12-01T00:00:00Z");
    const recentB = unSondageQuiCommence("2026-12-01T00:00:00Z");
    const autreAssociation = unSondageQuiCommence("2026-12-15T00:00:00Z", "association-2");
    for (const s of [ancien, recentA, autreAssociation, recentB]) await repository.enregistrer(s);

    const liste = await repository.listerParAssociation("association-1", undefined, 100);

    const [premierRecent, secondRecent] = [recentA.id, recentB.id].sort().reverse();
    expect(liste.map((s) => s.id)).toEqual([premierRecent, secondRecent, ancien.id]);
    expect(liste[2].options).toEqual(["Oui", "Non"]);
  });

  it("pagine par curseur sans doublon ni oubli, y compris à date égale", async () => {
    const ancien = unSondageQuiCommence("2026-11-01T00:00:00Z");
    const recentA = unSondageQuiCommence("2026-12-01T00:00:00Z");
    const recentB = unSondageQuiCommence("2026-12-01T00:00:00Z");
    for (const s of [ancien, recentA, recentB]) await repository.enregistrer(s);

    const page1 = await repository.listerParAssociation("association-1", undefined, 2);
    const dernier = page1[page1.length - 1];
    const page2 = await repository.listerParAssociation(
      "association-1",
      { debut: dernier.periode.dateDebut, id: dernier.id },
      2,
    );

    const [premierRecent, secondRecent] = [recentA.id, recentB.id].sort().reverse();
    expect(page1.map((s) => s.id)).toEqual([premierRecent, secondRecent]);
    expect(page2.map((s) => s.id)).toEqual([ancien.id]);
  });

  it("renvoie une liste vide pour une association sans sondage", async () => {
    expect(await repository.listerParAssociation("association-inconnue", undefined, 100)).toEqual([]);
  });

  describe("clôture", () => {
    it("un sondage neuf est relu ouvert", async () => {
      const sondage = unSondage();
      await repository.enregistrer(sondage);
      expect((await repository.trouverParId(sondage.id))!.closLe).toBeNull();
    });

    it("persiste la date de clôture, relue par id et par la liste", async () => {
      const sondage = unSondage();
      await repository.enregistrer(sondage);

      const charge = (await repository.trouverParId(sondage.id))!;
      charge.clore(plusTard);
      await repository.enregistrer(charge);

      expect((await repository.trouverParId(sondage.id))!.closLe).toEqual(plusTard);
      const [liste] = await repository.listerParAssociation("association-1", undefined, 10);
      expect(liste.closLe).toEqual(plusTard);
    });

    it("refuse un vote calculé sur une copie lue avant la clôture", async () => {
      const sondage = unSondage();
      await repository.enregistrer(sondage);

      const pourClore = (await repository.trouverParId(sondage.id))!;
      const pourVoter = (await repository.trouverParId(sondage.id))!;
      pourClore.clore(plusTard);
      pourVoter.voter(randomUUID(), "membre-1", ["Aix"], pendant);

      await repository.enregistrer(pourClore);
      await expect(repository.enregistrer(pourVoter)).rejects.toBeInstanceOf(ConflitDEcriture);

      const charge = (await repository.trouverParId(sondage.id))!;
      expect(charge.estClos).toBe(true);
      expect(charge.votes).toHaveLength(0);
    });
  });
});
