import { beforeEach, describe, expect, it } from "vitest";
import { Connecter, DelivreurJetons } from "../../src/application/cas-usage";
import { Email, IdentifiantsInvalides } from "../../src/domain/modele";
import { RefreshTokenRepositoryMemoire, UtilisateurRepositoryMemoire } from "../../src/infrastructure/memoire/repositories-memoire";

const ADA = { email: "ada@exemple.fr", motDePasse: "correct horse battery" };
const hacheur = { hacher: async (m: string) => `hash(${m})`, verifier: async (h: string, m: string) => h === `hash(${m})` };

describe("Connecter", () => {
  let refresh: RefreshTokenRepositoryMemoire;
  let connecter: Connecter;

  beforeEach(async () => {
    const utilisateurs = new UtilisateurRepositoryMemoire();
    await utilisateurs.enregistrer({ id: "u-1", email: Email.de(ADA.email), hashMotDePasse: `hash(${ADA.motDePasse})`, role: "membre" });
    refresh = new RefreshTokenRepositoryMemoire();
    let n = 0;
    let o = 0;
    const opaques = {
      nouveau: () => { const valeur = `opaque-${++o}`; return { valeur, empreinte: opaques.empreinte(valeur) }; },
      empreinte: (v: string) => `empreinte(${v})`,
    };
    const ids = { nouveau: () => `id-${++n}` };
    const jetons = new DelivreurJetons({ emettre: async (u) => `acces-${u.id}` }, opaques, refresh, ids);
    connecter = new Connecter(utilisateurs, hacheur, jetons, ids, { maintenant: () => new Date("2026-12-14T10:00:00Z") });
  });

  it("délivre deux jetons et ne stocke que l'empreinte du refresh token, pour 7 jours", async () => {
    expect(await connecter.executer(ADA)).toEqual({ jetonAcces: "acces-u-1", refreshToken: "opaque-1" });
    expect(await refresh.parEmpreinte("empreinte(opaque-1)")).toEqual({
      id: "id-2", familleId: "id-1", utilisateurId: "u-1", empreinte: "empreinte(opaque-1)",
      expireLe: new Date("2026-12-21T10:00:00Z"), utiliseLe: null, revoqueLe: null,
    });
  });

  it("ouvre une nouvelle famille à chaque connexion", async () => {
    await connecter.executer(ADA);
    await connecter.executer(ADA);
    const a = await refresh.parEmpreinte("empreinte(opaque-1)");
    const b = await refresh.parEmpreinte("empreinte(opaque-2)");
    expect(a!.familleId).not.toBe(b!.familleId);
  });

  it("renvoie la même erreur pour un e-mail inconnu et un mauvais mot de passe", async () => {
    await expect(connecter.executer({ ...ADA, email: "bob@exemple.fr" })).rejects.toThrow(IdentifiantsInvalides);
    await expect(connecter.executer({ ...ADA, motDePasse: "faux" })).rejects.toThrow(IdentifiantsInvalides);
  });
});
