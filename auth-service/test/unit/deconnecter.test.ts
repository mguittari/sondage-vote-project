import { expect, it } from "vitest";
import { Deconnecter } from "../../src/application/cas-usage";
import { RefreshTokenRepositoryMemoire } from "../../src/infrastructure/memoire/repositories-memoire";

const MAINTENANT = new Date("2026-12-14T10:00:00Z");
const opaques = { nouveau: () => ({ valeur: "", empreinte: "" }), empreinte: (v: string) => `empreinte(${v})` };

it("révoque toute la famille du jeton présenté, et seulement elle", async () => {
  const refresh = new RefreshTokenRepositoryMemoire();
  for (const [id, familleId] of [["a1", "f-1"], ["a2", "f-1"], ["b1", "f-2"]]) {
    await refresh.enregistrer({
      id, familleId, utilisateurId: "u-1", empreinte: `empreinte(${id})`,
      expireLe: new Date("2026-12-21T10:00:00Z"), utiliseLe: null, revoqueLe: null,
    });
  }
  const deconnecter = new Deconnecter(opaques, refresh, { maintenant: () => MAINTENANT });

  await deconnecter.executer("a2");
  await deconnecter.executer("inconnu"); // ignoré, sans erreur

  const revoqueLe = async (id: string) => (await refresh.parEmpreinte(`empreinte(${id})`))!.revoqueLe;
  expect(await revoqueLe("a1")).toEqual(MAINTENANT);
  expect(await revoqueLe("a2")).toEqual(MAINTENANT);
  expect(await revoqueLe("b1")).toBeNull();
});
