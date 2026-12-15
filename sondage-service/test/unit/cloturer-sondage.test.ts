import { describe, expect, it } from "vitest";
import { ClotureReservee, CloturerSondage } from "../../src/application/cloturer-sondage";
import type { Demandeur } from "../../src/application/demandeur";
import { SondageIntrouvable } from "../../src/application/erreurs";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage, SondageClos, SondageDejaClos } from "../../src/domain/sondage";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { HorlogeFixe, IdsSequentiels } from "./doublures";

const instant = new Date("2026-12-15T12:00:00.000Z");
const createur: Demandeur = { id: "createur-1", role: "membre" };
const autreMembre: Demandeur = { id: "membre-2", role: "membre" };
const admin: Demandeur = { id: "admin-1", role: "admin" };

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
  it("le créateur clôture : la date de l'horloge est enregistrée et renvoyée", async () => {
    const { sondages, usage } = await contexte();

    const sondage = await usage.executer("sondage-1", createur);

    expect(sondage.closLe).toEqual(instant);
    const relu = (await sondages.trouverParId("sondage-1"))!;
    expect(relu.closLe).toEqual(instant);
    expect(() => relu.voter("vote-3", "membre-3", ["Aix"], instant)).toThrow(SondageClos);
  });

  it("publie exactement un événement autonome, après l'enregistrement", async () => {
    const { sondages, publieur } = await contexte();
    const usage = new CloturerSondage(sondages, {
      publier: async evenement => {
        expect((await sondages.trouverParId("sondage-1"))!.closLe).toEqual(instant);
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
  });

  it("un admin peut clôturer le sondage d'un autre", async () => {
    const { usage, publieur } = await contexte();
    expect((await usage.executer("sondage-1", admin)).estClos).toBe(true);
    expect(publieur.evenements).toHaveLength(1);
  });

  it("refuse un membre qui n'est pas le créateur, sans enregistrer ni publier", async () => {
    const { usage, publieur, sondages } = await contexte();

    await expect(usage.executer("sondage-1", autreMembre)).rejects.toBeInstanceOf(ClotureReservee);

    expect(publieur.evenements).toEqual([]);
    expect((await sondages.trouverParId("sondage-1"))!.closLe).toBeNull();
  });

  it("refuse un sondage absent sans publication", async () => {
    const { usage, publieur } = await contexte();
    await expect(usage.executer("absent", createur)).rejects.toBeInstanceOf(SondageIntrouvable);
    expect(publieur.evenements).toEqual([]);
  });

  it("refuse une seconde clôture et ne republie pas", async () => {
    const { usage, publieur } = await contexte();
    await usage.executer("sondage-1", createur);
    await expect(usage.executer("sondage-1", admin)).rejects.toBeInstanceOf(SondageDejaClos);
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
    expect((await sondages.trouverParId("sondage-1"))!.closLe).toBeNull();
  });
});
