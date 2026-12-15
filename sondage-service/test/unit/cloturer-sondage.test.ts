import { describe, expect, it } from "vitest";
import { ClotureReservee, CloturerSondage } from "../../src/application/cloturer-sondage";
import type { Demandeur } from "../../src/application/demandeur";
import { SondageIntrouvable } from "../../src/application/erreurs";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { Sondage, SondageDejaClos } from "../../src/domain/sondage";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { HorlogeFixe } from "./doublures";

const maintenant = new Date("2026-12-05T10:00:00Z");
const createur: Demandeur = { id: "membre-createur", role: "membre" };
const autreMembre: Demandeur = { id: "membre-2", role: "membre" };
const admin: Demandeur = { id: "admin-1", role: "admin" };

async function contexte() {
  const sondages = new SondageRepositoryMemoire();
  await sondages.enregistrer(Sondage.creer({
    id: "sondage-1",
    question: "Où se réunir ?",
    options: ["Aix", "Toulon"],
    mode: "unique",
    periode: new PeriodeSondage(new Date("2026-12-01T00:00:00Z"), new Date("2026-12-10T00:00:00Z")),
    associationId: "association-1",
    createurId: createur.id,
  }));
  return { sondages, usage: new CloturerSondage(sondages, new HorlogeFixe(maintenant)) };
}

describe("CloturerSondage", () => {
  it("le créateur clôture son sondage, à l'heure de l'horloge, et la clôture est enregistrée", async () => {
    const { sondages, usage } = await contexte();

    const sondage = await usage.executer("sondage-1", createur);

    expect(sondage.closLe).toEqual(maintenant);
    expect((await sondages.trouverParId("sondage-1"))?.closLe).toEqual(maintenant);
  });

  it("un admin peut clôturer le sondage d'un autre", async () => {
    const { usage } = await contexte();
    expect((await usage.executer("sondage-1", admin)).estClos).toBe(true);
  });

  it("refuse un membre qui n'est pas le créateur, sans rien enregistrer", async () => {
    const { sondages, usage } = await contexte();

    await expect(usage.executer("sondage-1", autreMembre)).rejects.toBeInstanceOf(ClotureReservee);
    expect((await sondages.trouverParId("sondage-1"))?.estClos).toBe(false);
  });

  it("signale un sondage inconnu", async () => {
    const { usage } = await contexte();
    await expect(usage.executer("absent", createur)).rejects.toBeInstanceOf(SondageIntrouvable);
  });

  it("refuse de clôturer deux fois", async () => {
    const { usage } = await contexte();
    await usage.executer("sondage-1", createur);
    await expect(usage.executer("sondage-1", admin)).rejects.toBeInstanceOf(SondageDejaClos);
  });
});
