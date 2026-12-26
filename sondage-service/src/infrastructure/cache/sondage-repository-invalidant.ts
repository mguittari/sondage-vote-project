import type { PositionCurseurSondage, SondageRepository } from "../../application/ports";
import type { Sondage } from "../../domain/sondage";
import type { CacheCleValeur } from "./cache";
import { cleResultats } from "./consulter-resultats-en-cache";

// Décorateur du repository : toute écriture d'un sondage (vote, clôture…) passe par enregistrer(),
// qui supprime ensuite l'entrée de cache de ses résultats. La lecture suivante relit la base.
export class SondageRepositoryInvalidant implements SondageRepository {
  constructor(
    private readonly sondages: SondageRepository,
    private readonly cache: CacheCleValeur,
  ) {}

  trouverParId(id: string): Promise<Sondage | null> {
    return this.sondages.trouverParId(id);
  }

  listerParAssociation(associationId: string, après: PositionCurseurSondage | undefined, limite: number): Promise<Sondage[]> {
    return this.sondages.listerParAssociation(associationId, après, limite);
  }

  async enregistrer(sondage: Sondage): Promise<void> {
    // D'abord la base, puis le cache : si l'écriture échoue (conflit…), le cache reste valable.
    await this.sondages.enregistrer(sondage);
    // Une invalidation ratée n'est pas avalée : mieux vaut une erreur qu'une donnée périmée.
    await this.cache.supprimer(cleResultats(sondage.id));
  }
}
