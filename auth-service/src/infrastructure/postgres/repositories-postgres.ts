import type { Pool } from "pg";
import type { RefreshTokenRepository, UtilisateurRepository } from "../../application/ports";
import { Email, type RefreshToken, type Role, type Utilisateur } from "../../domain/modele";

export class UtilisateurRepositoryPostgres implements UtilisateurRepository {
  constructor(private pool: Pool) { }

  async parEmail(email: string) { return this.un("email = $1", email); }
  async parId(id: string) { return this.un("id = $1", id); }

  /** Crée le compte, ou le met à jour s'il existe déjà. */
  async enregistrer(u: Utilisateur) {
    await this.pool.query(
      `INSERT INTO utilisateurs (id, email, hash_mot_de_passe, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET email = $2, hash_mot_de_passe = $3, role = $4`,
      [u.id, u.email.valeur, u.hashMotDePasse, u.role],
    );
  }

  /** Cherche un compte. */
  private async un(condition: string, valeur: string): Promise<Utilisateur | null> {
    // `condition` est écrite dans le code, jamais reçue de l'extérieur (injection SQL).
    const { rows } = await this.pool.query(`SELECT * FROM utilisateurs WHERE ${condition}`, [valeur]);
    if (rows.length === 0) return null;
    const r = rows[0];
    return { id: r.id, email: Email.de(r.email), hashMotDePasse: r.hash_mot_de_passe, role: r.role as Role };
  }
}

export class RefreshTokenRepositoryPostgres implements RefreshTokenRepository {
  constructor(private pool: Pool) { }

  /** Ajoute un refresh token. */
  async enregistrer(j: RefreshToken) {
    await this.pool.query(
      `INSERT INTO refresh_tokens (id, famille_id, utilisateur_id, empreinte, expire_le, utilise_le, revoque_le)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [j.id, j.familleId, j.utilisateurId, j.empreinte, j.expireLe, j.utiliseLe, j.revoqueLe],
    );
  }

  /** Cherche un jeton par son empreinte. */
  async parEmpreinte(empreinte: string): Promise<RefreshToken | null> {
    const { rows } = await this.pool.query<RefreshToken>(
      `SELECT id, famille_id AS "familleId", utilisateur_id AS "utilisateurId", empreinte,
              expire_le AS "expireLe", utilise_le AS "utiliseLe", revoque_le AS "revoqueLe"
         FROM refresh_tokens WHERE empreinte = $1`,
      [empreinte],
    );
    return rows[0] ?? null;
  }

  /** Renvoie true si le jeton n'avait jamais servi. */
  async marquerUtilise(id: string, maintenant: Date) {
    // Test et écriture dans la même requête : deux appels simultanés ne peuvent pas réussir tous les deux.
    const r = await this.pool.query(
      "UPDATE refresh_tokens SET utilise_le = $2 WHERE id = $1 AND utilise_le IS NULL",
      [id, maintenant],
    );
    return r.rowCount === 1;
  }

  /** Révoque les jetons de la famille qui ne le sont pas déjà. */
  async revoquerFamille(familleId: string, maintenant: Date) {
    await this.pool.query(
      "UPDATE refresh_tokens SET revoque_le = $2 WHERE famille_id = $1 AND revoque_le IS NULL",
      [familleId, maintenant],
    );
  }
}
