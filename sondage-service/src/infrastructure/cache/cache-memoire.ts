import type { CacheCleValeur } from "./cache";

// Doublure de Redis pour les tests : même contrat, durée de vie comprise.
export class CacheMemoire implements CacheCleValeur {
  private readonly entrees = new Map<string, { valeur: string; expireA: number }>();

  // L'horloge est injectable pour tester l'expiration sans attendre.
  constructor(private readonly maintenantMs: () => number = Date.now) {}

  async lire(cle: string): Promise<string | null> {
    const entree = this.entrees.get(cle);
    if (!entree) return null;
    if (entree.expireA <= this.maintenantMs()) {
      this.entrees.delete(cle);
      return null;
    }
    return entree.valeur;
  }

  async ecrire(cle: string, valeur: string, ttlSecondes: number): Promise<void> {
    this.entrees.set(cle, { valeur, expireA: this.maintenantMs() + ttlSecondes * 1000 });
  }

  async supprimer(cle: string): Promise<void> {
    this.entrees.delete(cle);
  }
}
