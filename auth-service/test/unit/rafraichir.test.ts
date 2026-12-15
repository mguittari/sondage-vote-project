import { beforeEach, describe, expect, it } from "vitest";
import { DelivreurJetons, Rafraichir } from "../../src/application/cas-usage";
import { Email, RefreshInvalide, ReutilisationDetectee } from "../../src/domain/modele";
import { RefreshTokenRepositoryMemoire, UtilisateurRepositoryMemoire } from "../../src/infrastructure/memoire/repositories-memoire";

const DEBUT = new Date("2026-12-14T10:00:00Z");
const EXPIRATION = new Date("2026-12-21T10:00:00Z");

describe("Rafraichir", () => {
  let maintenant: Date;
  let refresh: RefreshTokenRepositoryMemoire;
  let rafraichir: Rafraichir;

  // Point de départ : une connexion a délivré "opaque-0", dans la famille "f-1".
  beforeEach(async () => {
    maintenant = DEBUT;
    const utilisateurs = new UtilisateurRepositoryMemoire();
    await utilisateurs.enregistrer({ id: "u-1", email: Email.de("ada@exemple.fr"), hashMotDePasse: "h", role: "membre" });
    refresh = new RefreshTokenRepositoryMemoire();
    await refresh.enregistrer({
      id: "r-0", familleId: "f-1", utilisateurId: "u-1", empreinte: "empreinte(opaque-0)",
      expireLe: EXPIRATION, utiliseLe: null, revoqueLe: null,
    });
    let n = 0;
    let o = 0;
    const opaques = {
      nouveau: () => { const valeur = `opaque-${++o}`; return { valeur, empreinte: opaques.empreinte(valeur) }; },
      empreinte: (v: string) => `empreinte(${v})`,
    };
    const jetons = new DelivreurJetons({ emettre: async (u) => `acces-${u.id}` }, opaques, refresh, { nouveau: () => `r-${++n}` });
    rafraichir = new Rafraichir(utilisateurs, opaques, refresh, jetons, { maintenant: () => maintenant });
  });

  it("marque le jeton utilisé et en délivre un nouveau dans la même famille", async () => {
    expect(await rafraichir.executer("opaque-0")).toEqual({ jetonAcces: "acces-u-1", refreshToken: "opaque-1" });
    expect((await refresh.parEmpreinte("empreinte(opaque-0)"))!.utiliseLe).toEqual(DEBUT);
    expect(await refresh.parEmpreinte("empreinte(opaque-1)")).toMatchObject({ familleId: "f-1", utiliseLe: null });
    await expect(rafraichir.executer("opaque-1")).resolves.toMatchObject({ refreshToken: "opaque-2" });
  });

  it("refuse un jeton déjà utilisé et révoque toute la famille, jeton légitime compris", async () => {
    await rafraichir.executer("opaque-0");
    await expect(rafraichir.executer("opaque-0")).rejects.toThrow(ReutilisationDetectee);
    await expect(rafraichir.executer("opaque-1")).rejects.toThrow(RefreshInvalide);
  });

  it("refuse un jeton inconnu", async () => {
    await expect(rafraichir.executer("inconnu")).rejects.toThrow(RefreshInvalide);
  });

  it("refuse un jeton dès l'instant de son expiration", async () => {
    maintenant = EXPIRATION;
    await expect(rafraichir.executer("opaque-0")).rejects.toThrow(RefreshInvalide);
  });

  it("refuse un jeton révoqué", async () => {
    await refresh.revoquerFamille("f-1", DEBUT);
    await expect(rafraichir.executer("opaque-0")).rejects.toThrow(RefreshInvalide);
  });
});
