import { describe, expect, it } from "vitest";
import { CloturerSondage, CreateurRequis } from "../../src/application/cloturer-sondage";
import { SondageIntrouvable } from "../../src/application/erreurs";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage, SondageDejaClos, SondageHorsPeriode } from "../../src/domain/sondage";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { HorlogeFixe, IdsSequentiels } from "./doublures";

const instant = new Date("2026-12-15T12:00:00.000Z");
const createur = { id: "createur-1", role: "admin" as const };

async function contexte() {
  const sondages = new SondageRepositoryMemoire();
  const publieur = new PublieurEvenementsMemoire();
  const sondage = Sondage.creer({
    id: "sondage-1", question: "Où se réunir ?", options: ["Aix", "Toulon", "Nice"],
    mode: "multiple", associationId: "association-1", createurId: createur.id,
    periode: new PeriodeSondage(new Date("2026-12-01"), new Date("2027-01-01")),
  });
  sondage.voter("vote-1", "membre-1", ["Aix", "Nice"], instant);
  sondage.voter("vote-2", "membre-2", ["Aix"], instant);
  await sondages.enregistrer(sondage);
  const usage = new CloturerSondage(sondages, publieur, new IdsSequentiels("evenement"), new HorlogeFixe(instant));
  return { sondages, publieur, usage };
}

describe("CloturerSondage", () => {
  it("enregistre la clôture puis publie exactement un événement autonome", async () => {
    const { sondages, publieur } = await contexte();
    const usage = new CloturerSondage(sondages, {
      publier: async evenement => {
        expect((await sondages.trouverParId("sondage-1"))!.clotureLe).toEqual(instant);
        await publieur.publier(evenement);
      },
    }, new IdsSequentiels("evenement"), new HorlogeFixe(instant));
    await usage.executer("sondage-1", createur);
    expect(publieur.evenements).toEqual([{
      type: "SondageClos", evenementId: "evenement-001", date: instant.toISOString(),
      sondageId: "sondage-1", associationId: "association-1", question: "Où se réunir ?",
      options: ["Aix", "Toulon", "Nice"],
      bulletins: [{ choix: ["Aix", "Nice"] }, { choix: ["Aix"] }],
    }]);
    const relu = (await sondages.trouverParId("sondage-1"))!;
    expect(() => relu.voter("vote-3", "membre-3", ["Aix"], instant)).toThrow(SondageHorsPeriode);
  });

  it("refuse un autre utilisateur, même administrateur, sans publication", async () => {
    const { usage, publieur, sondages } = await contexte();
    await expect(usage.executer("sondage-1", { id: "autre", role: "admin" })).rejects.toThrow(CreateurRequis);
    expect(publieur.evenements).toEqual([]);
    expect((await sondages.trouverParId("sondage-1"))!.clotureLe).toBeNull();
  });

  it("refuse un sondage absent sans publication", async () => {
    const { usage, publieur } = await contexte();
    await expect(usage.executer("absent", createur)).rejects.toThrow(SondageIntrouvable);
    expect(publieur.evenements).toEqual([]);
  });

  it("ne republie pas lors d'une seconde clôture", async () => {
    const { usage, publieur } = await contexte();
    await usage.executer("sondage-1", createur);
    await expect(usage.executer("sondage-1", createur)).rejects.toThrow(SondageDejaClos);
    expect(publieur.evenements).toHaveLength(1);
  });

  it("ne publie rien si l'enregistrement échoue", async () => {
    const { sondages, publieur } = await contexte();
    const panne = new Error("Échec de l'enregistrement");
    const usage = new CloturerSondage({
      trouverParId: id => sondages.trouverParId(id),
      enregistrer: async () => { throw panne; },
    }, publieur, new IdsSequentiels("evenement"), new HorlogeFixe(instant));
    await expect(usage.executer("sondage-1", createur)).rejects.toThrow(panne);
    expect(publieur.evenements).toEqual([]);
    expect((await sondages.trouverParId("sondage-1"))!.clotureLe).toBeNull();
  });
});
