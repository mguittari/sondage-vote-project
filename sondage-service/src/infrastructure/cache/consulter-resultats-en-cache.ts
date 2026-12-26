import type { ConsulterResultatsSondage, ResultatsSondage } from "../../application/consulter-resultats-sondage";
import type { CacheCleValeur } from "./cache";

/** Clé partagée par la lecture et par l'invalidation : une seule définition. */
export const cleResultats = (sondageId: string) => `resultats_sondage:${sondageId}`;

// Décorateur cache-aside : même contrat que le cas d'usage, qu'il enveloppe sans le modifier.
// 1. lire le cache ; 2. s'il est vide, appeler le cas d'usage (donc la base) ; 3. remplir le cache.
export class ConsulterResultatsEnCache implements Pick<ConsulterResultatsSondage, "executer"> {
  constructor(
    private readonly lecture: Pick<ConsulterResultatsSondage, "executer">,
    private readonly cache: CacheCleValeur,
    private readonly ttlSecondes: number,
  ) {}

  async executer(sondageId: string): Promise<ResultatsSondage> {
    const cle = cleResultats(sondageId);

    // Le cache n'est qu'une accélération : s'il est en panne, on lit la base.
    const enCache = await this.cache.lire(cle).catch(() => null);
    if (enCache !== null) return JSON.parse(enCache) as ResultatsSondage;

    // SondageIntrouvable remonte tel quel : on ne met pas en cache une absence.
    const resultats = await this.lecture.executer(sondageId);
    await this.cache.ecrire(cle, JSON.stringify(resultats), this.ttlSecondes).catch(() => undefined);
    return resultats;
  }
}
