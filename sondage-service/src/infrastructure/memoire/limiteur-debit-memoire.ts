import { decider, type DecisionDebit, type LimiteurDebit } from "../http/limiteur-debit";

/** Fenêtre fixe en mémoire, pour les tests : l'état n'est pas partagé entre instances. */
export class LimiteurDebitMemoire implements LimiteurDebit {
  private readonly fenetres = new Map<string, { compteur: number; fin: number }>();

  constructor(
    private readonly limite: number,
    private readonly fenetreMs: number,
    private readonly maintenant: () => number = Date.now,
  ) {}

  async consommer(cle: string): Promise<DecisionDebit> {
    const t = this.maintenant();
    let fenetre = this.fenetres.get(cle);
    if (!fenetre || fenetre.fin <= t) {
      fenetre = { compteur: 0, fin: t + this.fenetreMs };
      this.fenetres.set(cle, fenetre);
    }
    fenetre.compteur++;
    return decider(this.limite, fenetre.compteur, fenetre.fin - t);
  }
}
