/** Réponse du limiteur pour une requête. */
export interface DecisionDebit {
  autorisee: boolean;
  limite: number;
  restantes: number;
  /** Délai avant la prochaine fenêtre, en secondes entières (au moins 1). */
  reessayerDansSecondes: number;
}

/** Port du limiteur : compte une requête pour la clé et dit si elle passe. */
export interface LimiteurDebit {
  consommer(cle: string): Promise<DecisionDebit>;
}

/** Fenêtre fixe : traduit un compteur et son temps restant en décision, pour tous les adapters. */
export function decider(limite: number, compteur: number, resteMs: number): DecisionDebit {
  return {
    autorisee: compteur <= limite,
    limite,
    restantes: Math.max(0, limite - compteur),
    reessayerDansSecondes: Math.max(1, Math.ceil(resteMs / 1000)),
  };
}
