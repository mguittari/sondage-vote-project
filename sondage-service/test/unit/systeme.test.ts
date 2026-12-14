import { describe, expect, it } from "vitest";
import { GenerateurUuid } from "../../src/infrastructure/systeme/generateur-uuid";
import { HorlogeSysteme } from "../../src/infrastructure/systeme/horloge-systeme";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("GenerateurUuid", () => {
  it("produit des UUID v4", () => {
    expect(new GenerateurUuid().nouveau()).toMatch(UUID_V4);
  });

  it("produit un identifiant différent à chaque appel", () => {
    const ids = new GenerateurUuid();
    expect(ids.nouveau()).not.toBe(ids.nouveau());
  });
});

describe("HorlogeSysteme", () => {
  it("donne l'heure courante", () => {
    const avant = Date.now();
    const maintenant = new HorlogeSysteme().maintenant().getTime();
    const apres = Date.now();
    expect(maintenant).toBeGreaterThanOrEqual(avant);
    expect(maintenant).toBeLessThanOrEqual(apres);
  });

  it("renvoie une nouvelle Date à chaque appel", () => {
    const horloge = new HorlogeSysteme();
    expect(horloge.maintenant()).not.toBe(horloge.maintenant());
  });
});
