import type { RefreshTokenRepository, UtilisateurRepository } from "../../application/ports";
import type { RefreshToken, Utilisateur } from "../../domain/modele";

export class UtilisateurRepositoryMemoire implements UtilisateurRepository {
  private parIdMap = new Map<string, Utilisateur>();
  async parEmail(email: string) {
    return [...this.parIdMap.values()].find((u) => u.email.valeur === email) ?? null;
  }
  async parId(id: string) { return this.parIdMap.get(id) ?? null; }
  async enregistrer(u: Utilisateur) { this.parIdMap.set(u.id, u); }
}

export class RefreshTokenRepositoryMemoire implements RefreshTokenRepository {
  private jetons = new Map<string, RefreshToken>();
  async enregistrer(jeton: RefreshToken) { this.jetons.set(jeton.id, jeton); }
  async parEmpreinte(empreinte: string) {
    return [...this.jetons.values()].find((j) => j.empreinte === empreinte) ?? null;
  }
  /** Renvoie true si le jeton n'avait jamais servi. */
  async marquerUtilise(id: string, maintenant: Date) {
    // Aucun `await` entre le test et l'écriture : deux appels ne peuvent pas réussir tous les deux.
    const jeton = this.jetons.get(id);
    if (!jeton || jeton.utiliseLe) return false;
    this.jetons.set(id, { ...jeton, utiliseLe: maintenant });
    return true;
  }
  /** Révoque les jetons de la famille qui ne le sont pas déjà. */
  async revoquerFamille(familleId: string, maintenant: Date) {
    for (const j of this.jetons.values()) {
      if (j.familleId === familleId && !j.revoqueLe) this.jetons.set(j.id, { ...j, revoqueLe: maintenant });
    }
  }
}
