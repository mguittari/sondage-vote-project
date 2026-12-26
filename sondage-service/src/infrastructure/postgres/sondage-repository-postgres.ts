import type { Pool } from "pg";
import type { PositionCurseurSondage, SondageRepository } from "../../application/ports";
import { ConflitDEcriture } from "../../application/erreurs";
import { PeriodeSondage } from "../../domain/PeriodeSondage";
import { Sondage, type ModeDeChoix } from "../../domain/sondage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LigneSondage {
    question: string; mode: ModeDeChoix; debut: Date; fin: Date;
    association_id: string; createur_id: string; version: number; cloture_le: Date | null;
}
interface LigneChoix { id: string; votant_id: string; le: Date; libelle: string }

export class SondageRepositoryPostgres implements SondageRepository {

    private readonly versions = new WeakMap<Sondage, number>();

    constructor(private readonly pool: Pool) { }

    async trouverParId(id: string): Promise<Sondage | null> {
        if (!UUID.test(id)) return null;

        const { rows } = await this.pool.query<LigneSondage>(
            `SELECT question, mode, debut, fin, association_id, createur_id, version, cloture_le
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
            closLe: ligne.cloture_le,
        });
        this.versions.set(sondage, ligne.version);
        return sondage;
    }

    async listerParAssociation(associationId: string, après: PositionCurseurSondage | undefined, limite: number): Promise<Sondage[]> {
        const { rows } = await this.pool.query<{
            id: string; question: string; mode: ModeDeChoix; debut: Date; fin: Date;
            association_id: string; createur_id: string; cloture_le: Date | null; libelle: string | null;
        }>(
            `WITH page AS (
                SELECT id, question, mode, debut, fin, association_id, createur_id, cloture_le
                  FROM sondages
                 WHERE association_id = $1
                   AND ($2::timestamptz IS NULL OR (debut, id) < ($2::timestamptz, $3::uuid))
                 ORDER BY debut DESC, id DESC
                 LIMIT $4
            )
            SELECT page.id, page.question, page.mode, page.debut, page.fin,
                   page.association_id, page.createur_id, page.cloture_le, options.libelle
              FROM page
              LEFT JOIN sondage_options AS options ON options.sondage_id = page.id
             ORDER BY page.debut DESC, page.id DESC, options.rang`,
            [associationId, après?.debut ?? null, après?.id ?? null, limite],
        );

        const sondages = new Map<string, { question: string; mode: ModeDeChoix; debut: Date; fin: Date;
            associationId: string; createurId: string; closLe: Date | null; options: string[] }>();
        for (const ligne of rows) {
            let valeur = sondages.get(ligne.id);
            if (!valeur) {
                valeur = {
                    question: ligne.question,
                    mode: ligne.mode,
                    debut: ligne.debut,
                    fin: ligne.fin,
                    associationId: ligne.association_id,
                    createurId: ligne.createur_id,
                    closLe: ligne.cloture_le,
                    options: [],
                };
                sondages.set(ligne.id, valeur);
            }
            if (ligne.libelle !== null) valeur.options.push(ligne.libelle);
        }

        return [...sondages].map(([id, valeur]) => Sondage.restaurer(id, {
            question: valeur.question,
            options: valeur.options,
            mode: valeur.mode,
            periode: new PeriodeSondage(valeur.debut, valeur.fin),
            associationId: valeur.associationId,
            createurId: valeur.createurId,
            votes: [],
            closLe: valeur.closLe,
        }));
    }

    async enregistrer(sondage: Sondage): Promise<void> {
        const client = await this.pool.connect();
        try {
            await client.query("BEGIN");
            const version = this.versions.get(sondage);

            if (version === undefined) {
                // sondage neuf
                await client.query(
                    `INSERT INTO sondages (id, question, mode, debut, fin, association_id, createur_id, cloture_le, version)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0)`,
                    [sondage.id, sondage.question, sondage.mode, sondage.periode.dateDebut,
                    sondage.periode.dateFin, sondage.associationId, sondage.createurId, sondage.closLe],
                );
                for (const [rang, libelle] of sondage.options.entries()) {
                    await client.query(
                        "INSERT INTO sondage_options (sondage_id, rang, libelle) VALUES ($1, $2, $3)",
                        [sondage.id, rang, libelle],
                    );
                }
            } else {
                const r = await client.query(
                    // La clôture est le seul champ du sondage qui change après sa création.
                    "UPDATE sondages SET version = version + 1, cloture_le = $3 WHERE id = $1 AND version = $2",
                    [sondage.id, version, sondage.closLe],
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
