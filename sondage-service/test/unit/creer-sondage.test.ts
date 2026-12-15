import { describe, expect, it } from "vitest";
import { AssociationIntrouvable, CreerSondage } from "../../src/application/creer-sondage";
import { RoleInsuffisant, type Demandeur } from "../../src/application/demandeur";
import { PeriodeSondage } from "../../src/domain/PeriodeSondage";
import { OptionsInsuffisantes, type NouveauSondage } from "../../src/domain/sondage";
import { SondageRepositoryMemoire } from "../../src/infrastructure/memoire/sondage-repository-memoire";
import { PublieurEvenementsMemoire } from "../../src/infrastructure/memoire/publieur-evenements-memoire";
import { IdsSequentiels } from "./doublures";

const commande: Omit<NouveauSondage, "id" | "createurId"> = {
  question: "Où se réunir ?",
  options: ["Aix", "Toulon"],
  mode: "unique",
  periode: new PeriodeSondage(
    new Date("2026-12-01T00:00:00Z"),
    new Date("2026-12-10T00:00:00Z"),
  ),
  associationId: "association-1",
};
const admin: Demandeur = { id: "createur-1", role: "admin" };

function contexte(associationExiste = true) {
  const sondages = new SondageRepositoryMemoire();
  const associationsVerifiees: string[] = [];
  const usage = new CreerSondage(
    { existe: async id => {
      associationsVerifiees.push(id);
      return associationExiste;
    } },
    sondages,
    new IdsSequentiels("sondage"),
    new PublieurEvenementsMemoire(),
    { maintenant: () => new Date("2026-12-15T12:00:00Z") },
  );
  return { usage, sondages, associationsVerifiees };
}

describe("CreerSondage", () => {
  it("crée et enregistre un sondage lié à une association existante", async () => {
    const { usage, sondages, associationsVerifiees } = contexte();

    const sondage = await usage.executer(commande, admin);

    expect(associationsVerifiees).toEqual(["association-1"]);
    expect(sondage.id).toBe("sondage-001");
    expect(sondage.associationId).toBe("association-1");
    expect(sondage.createurId).toBe("createur-1");
    expect(sondage.options).toEqual(["Aix", "Toulon"]);
    expect(sondage.votes).toEqual([]);
    expect(await sondages.trouverParId(sondage.id)).toEqual(sondage);
  });

  it("refuse un demandeur qui n'est pas administrateur", async () => {
    const { usage, sondages } = contexte();

    await expect(usage.executer(commande, { id: "membre-1", role: "membre" })).rejects.toThrow(RoleInsuffisant);
    expect(await sondages.trouverParId("sondage-001")).toBeNull();
  });

  it("refuse une association introuvable sans enregistrer de sondage", async () => {
    const { usage, sondages } = contexte(false);

    await expect(usage.executer(commande, admin)).rejects.toThrow(AssociationIntrouvable);
    expect(await sondages.trouverParId("sondage-001")).toBeNull();
  });

  it("laisse le domaine refuser un sondage invalide", async () => {
    const { usage, sondages } = contexte();

    await expect(usage.executer({ ...commande, options: ["Aix"] }, admin))
      .rejects.toThrow(OptionsInsuffisantes);
    expect(await sondages.trouverParId("sondage-001")).toBeNull();
  });

  it("publie SondagePublie après l'enregistrement, et rien si la création échoue", async () => {
    const sondages = new SondageRepositoryMemoire();
    const publieur = new PublieurEvenementsMemoire();
    const usage = new CreerSondage(
      { existe: async () => true }, sondages, new IdsSequentiels("evenement"),
      publieur, { maintenant: () => new Date("2026-12-15T12:00:00Z") });

    const sondage = await usage.executer(commande, admin);
    expect(await sondages.trouverParId(sondage.id)).not.toBeNull();
    expect(publieur.evenements).toEqual([{
      type: "SondagePublie", evenementId: "evenement-002",
      date: "2026-12-15T12:00:00.000Z", sondageId: sondage.id,
      associationId: "association-1", question: commande.question,
    }]);
    await expect(usage.executer({ ...commande, options: ["Aix"] }, admin))
      .rejects.toThrow(OptionsInsuffisantes);
    expect(publieur.evenements).toHaveLength(1);
  });
});
