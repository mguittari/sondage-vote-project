import type { Redis } from "ioredis";
import type { CacheCleValeur } from "./cache";

// Cache partagé entre les instances du service : l'état est dans Redis, pas en mémoire.
export class CacheRedis implements CacheCleValeur {
  constructor(private readonly redis: Redis) {}

  async lire(cle: string): Promise<string | null> {
    return this.redis.get(cle);
  }

  async ecrire(cle: string, valeur: string, ttlSecondes: number): Promise<void> {
    // SET … EX : la valeur et sa durée de vie en une seule commande, donc atomiquement.
    await this.redis.set(cle, valeur, "EX", ttlSecondes);
  }

  async supprimer(cle: string): Promise<void> {
    await this.redis.del(cle);
  }
}
