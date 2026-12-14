import type { Pool } from "pg";
import type { SondageRepository } from "../../application/ports";
import { ConflitDEcriture } from "../../application/erreurs";
import { PeriodeSondage } from "../../domain/PeriodeSondage";
import { Sondage, type ModeDeChoix } from "../../domain/sondage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LigneSondage {
    question: string; mode: ModeDeChoix; debut: Date; fin: Date;
    association_id: string; createur_id: string; version: number;
}
interface LigneChoix { id: string; votant_id: string; le: Date; libelle: string }

export class SondageRepositoryPostgres implements SondageRepository {

    private readonly versions = new WeakMap<Sondage, number>();

    constructor(private readonly pool: Pool) { }

    async trouverParId(id: string): Promise<Sondage | null> {
        if (!UUID.test(id)) return null;

        const { rows } = await this.pool.query<LigneSondage>(
            `SELECT question, mode, debut, fin, association_id, createur_id, version
       FROM sondages WHERE id = $1`,
            [id],
        );
        const ligne = rows[0];
        if (!ligne) return null;

        const options = await this.pool.query<{ libelle: string }>(
            "SELECT libelle FROM sondage_options WHERE sondage_id = $1 ORDER BY rang",
            [id],
        );

        const choix = await this.pool.query<LigneChoix>(
            `SELECT v.id, v.votant_id, v.le, c.libelle
       FROM votes v JOIN vote_choix c ON c.vote_id = v.id
      WHERE v.sondage_id = $1
      ORDER BY v.le, v.id, c.rang`,
            [id],
        );


        const parVote = new Map<string, { id: string; votantId: string; le: Date; options: string[] }>();
        for (const l of choix.rows) {
            let vote = parVote.get(l.id);
            if (!vote) {
                vote = { id: l.id, votantId: l.votant_id, le: l.le, options: [] };
                parVote.set(l.id, vote);
            }
            vote.options.push(l.libelle);
        }

        const sondage = Sondage.restaurer(id, {
            question: ligne.question,
            options: options.rows.map((o) => o.libelle),
            mode: ligne.mode,
            periode: new PeriodeSondage(ligne.debut, ligne.fin),
            associationId: ligne.association_id,
            createurId: ligne.createur_id,
            votes: [...parVote.values()],
        });
        this.versions.set(sondage, ligne.version);
        return sondage;
    }

    // Ordre de l'ADR 0001 : debut puis id décroissants (id départage les dates égales).
    async listerParAssociation(associationId: string): Promise<Sondage[]> {
        const { rows } = await this.pool.query<{ id: string }>(
            `SELECT id FROM sondages
              WHERE association_id = $1
              ORDER BY debut DESC, id DESC`,
            [associationId],
        );
        const sondages = await Promise.all(rows.map((l) => this.trouverParId(l.id)));
        return sondages.filter((s): s is Sondage => s !== null);
    }

    async enregistrer(sondage: Sondage): Promise<void> {
        const client = await this.pool.connect();
        try {
            await client.query("BEGIN");
            const version = this.versions.get(sondage);

            if (version === undefined) {
                // sondage neuf
                await client.query(
                    `INSERT INTO sondages (id, question, mode, debut, fin, association_id, createur_id, version)
   VALUES ($1, $2, $3, $4, $5, $6, $7, 0)`,
                    [sondage.id, sondage.question, sondage.mode, sondage.periode.dateDebut,
                    sondage.periode.dateFin, sondage.associationId, sondage.createurId],
                );
                for (const [rang, libelle] of sondage.options.entries()) {
                    await client.query(
                        "INSERT INTO sondage_options (sondage_id, rang, libelle) VALUES ($1, $2, $3)",
                        [sondage.id, rang, libelle],
                    );
                }
            } else {
                const r = await client.query(
                    "UPDATE sondages SET version = version + 1 WHERE id = $1 AND version = $2",
                    [sondage.id, version],
                );
                if (r.rowCount === 0) throw new ConflitDEcriture();
            }

            for (const vote of sondage.votes) {
                const r = await client.query(
                    `INSERT INTO votes (id, sondage_id, votant_id, le) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING`,
                    [vote.id, sondage.id, vote.votantId, vote.le],
                );
                if (r.rowCount === 0) continue;               
                // ce vote était déjà en base
                for (const [rang, libelle] of vote.options.entries()) {
                    await client.query(
                        "INSERT INTO vote_choix (vote_id, rang, libelle) VALUES ($1, $2, $3)",
                        [vote.id, rang, libelle],
                    );
                }
            }

            await client.query("COMMIT");
            this.versions.set(sondage, (version ?? -1) + 1);
        } catch (e) {
            await client.query("ROLLBACK");
            if (estViolationUnicite(e)) throw new ConflitDEcriture();
            throw e;
        } finally {
            client.release();
        }
    }
}

function estViolationUnicite(e: unknown): boolean {
    return typeof e === "object" && e !== null && (e as { code?: string }).code === "23505";
}