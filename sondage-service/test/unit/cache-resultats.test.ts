// Cache-aside des résultats et invalidation à l'écriture, avec le cache en mémoire.
import { describe, expect, it } from "vitest";
import { ConsulterResultatsSondage } from "../../src/application/consulter-resultats-sondage";
import type { Demandeur } from "../../src/application/demandeur";
import { SondageIntrouvable } from "../../src/application/erreurs";
import type { SondageRepository } from "../../src/application/ports";
import { Voter } from "../../src/application/voter";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage } from "../../src/domain/sondage";
import type { CacheCleValeur } from "../../src/infrastructure/cache/cache";
import { CacheMemoire } from "../../src/infrastructure/cache/cache-memoire";
import { cleResultats, ConsulterResultatsEnCache } from "../../src/infrastructure/cache/consulter-resultats-en-cache";
import { SondageRepositoryInvalidant } from "../../src/infrastructure/cache/sondage-repository-invalidant";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { HorlogeFixe, IdsSequentiels } from "./doublures";

const instant = new Date("2026-12-15T12:00:00.000Z");
const membre: Demandeur = { id: "membre-1", role: "membre" };

// Enveloppe le repository en mémoire pour compter les lectures : une lecture = un aller en base.
class RepositoryCompteur implements SondageRepository {
  lectures = 0;
  constructor(private readonly interne = new SondageRepositoryMemoire()) {}
  trouverParId(id: string) { this.lectures++; return this.interne.trouverParId(id); }
  listerParAssociation(...args: Parameters<SondageRepository["listerParAssociation"]>) {
    return this.interne.listerParAssociation(...args);
  }
  enregistrer(sondage: Sondage) { return this.interne.enregistrer(sondage); }
}

async function contexte(cache: CacheCleValeur = new CacheMemoire()) {
  const base = new RepositoryCompteur();
  await base.enregistrer(Sondage.creer({
    id: "sondage-1", question: "Où se réunir ?", options: ["Aix", "Toulon"], mode: "unique",
    associationId: "association-1", createurId: "createur-1",
    periode: new PeriodeSondage(new Date("2026-12-01"), new Date("2027-01-01")),
  }));
  const sondages = new SondageRepositoryInvalidant(base, cache);
  const lecture = new ConsulterResultatsEnCache(new ConsulterResultatsSondage(sondages), cache, 60);
  const voter = new Voter(sondages, { appartientA: async () => true }, new IdsSequentiels("vote"), new HorlogeFixe(instant));
  return { base, lecture, voter, cache };
}

describe("ConsulterResultatsEnCache (cache-aside)", () => {
  it("la deuxième lecture ne va pas en base", async () => {
    const { base, lecture } = await contexte();

    const premiere = await lecture.executer("sondage-1");
    const deuxieme = await lecture.executer("sondage-1");

    expect(base.lectures).toBe(1);
    expect(deuxieme).toEqual(premiere);
  });

  it("une écriture puis une lecture renvoie la nouvelle valeur", async () => {
    const { lecture, voter } = await contexte();
    expect((await lecture.executer("sondage-1")).nombreVotes).toBe(0); // met en cache

    await voter.executer({ sondageId: "sondage-1", choix: ["Aix"] }, membre);

    const apres = await lecture.executer("sondage-1");
    expect(apres.nombreVotes).toBe(1);
    expect(apres.options).toEqual([{ option: "Aix", nombreChoix: 1 }, { option: "Toulon", nombreChoix: 0 }]);
  });

  it("l'entrée expire après le TTL de sécurité", async () => {
    let maintenantMs = 0;
    const { base, lecture } = await contexte(new CacheMemoire(() => maintenantMs));
    await lecture.executer("sondage-1");

    maintenantMs = 59_000;
    await lecture.executer("sondage-1");
    expect(base.lectures).toBe(1);

    maintenantMs = 60_000;
    await lecture.executer("sondage-1");
    expect(base.lectures).toBe(2);
  });

  it("ne met pas en cache un sondage introuvable", async () => {
    const { lecture, cache } = await contexte();
    await expect(lecture.executer("absent")).rejects.toBeInstanceOf(SondageIntrouvable);
    expect(await cache.lire(cleResultats("absent"))).toBeNull();
  });

  it("cache en panne : la lecture passe par la base au lieu d'échouer", async () => {
    const enPanne: CacheCleValeur = {
      lire: async () => { throw new Error("Redis injoignable"); },
      ecrire: async () => { throw new Error("Redis injoignable"); },
      supprimer: async () => { throw new Error("Redis injoignable"); },
    };
    const { base, lecture } = await contexte(enPanne);

    expect((await lecture.executer("sondage-1")).sondageId).toBe("sondage-1");
    expect(base.lectures).toBe(1);
  });
});

describe("SondageRepositoryInvalidant", () => {
  it("supprime l'entrée de cache après l'écriture en base", async () => {
    const cache = new CacheMemoire();
    const base = new SondageRepositoryMemoire();
    const sondages = new SondageRepositoryInvalidant(base, cache);
    await cache.ecrire(cleResultats("sondage-1"), "ancien", 60);

    await sondages.enregistrer(Sondage.creer({
      id: "sondage-1", question: "Q ?", options: ["A", "B"], mode: "unique",
      associationId: "a", createurId: "c", periode: new PeriodeSondage(new Date("2026-12-01"), new Date("2027-01-01")),
    }));

    expect(await cache.lire(cleResultats("sondage-1"))).toBeNull();
    expect(await base.trouverParId("sondage-1")).not.toBeNull();
  });

  it("laisse le cache intact si l'écriture en base échoue", async () => {
    const cache = new CacheMemoire();
    const panne = new Error("conflit");
    const sondages = new SondageRepositoryInvalidant({
      trouverParId: async () => null,
      listerParAssociation: async () => [],
      enregistrer: async () => { throw panne; },
    }, cache);
    await cache.ecrire(cleResultats("sondage-1"), "valable", 60);

    await expect(sondages.enregistrer({ id: "sondage-1" } as Sondage)).rejects.toThrow(panne);

    expect(await cache.lire(cleResultats("sondage-1"))).toBe("valable");
  });
});
