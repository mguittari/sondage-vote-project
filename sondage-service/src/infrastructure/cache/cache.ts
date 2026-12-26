// Ce dont les décorateurs de cache ont besoin : un magasin clé → texte avec durée de vie.
// Interface de l'infrastructure : ni le domaine ni les cas d'usage ne la connaissent.
export interface CacheCleValeur {
  lire(cle: string): Promise<string | null>;
  ecrire(cle: string, valeur: string, ttlSecondes: number): Promise<void>;
  supprimer(cle: string): Promise<void>;
}
