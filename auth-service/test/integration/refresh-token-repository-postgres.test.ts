import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RefreshTokenRepositoryPostgres } from "../../src/infrastructure/postgres/repositories-postgres";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://app:app@localhost:5432/auth" });
const refresh = new RefreshTokenRepositoryPostgres(pool);
const utilisateurId = randomUUID();

beforeAll(async () => {
  await pool.query("INSERT INTO utilisateurs (id, email, hash_mot_de_passe, role) VALUES ($1, $2, 'h', 'membre')", [
    utilisateurId, `${utilisateurId}@exemple.fr`,
  ]);
  // Deux connexions déjà ouvertes, pour que les deux marquages partent vraiment en même temps.
  await Promise.all([pool.query("SELECT pg_sleep(0.05)"), pool.query("SELECT pg_sleep(0.05)")]);
});

afterAll(async () => {
  await pool.query("DELETE FROM utilisateurs WHERE id = $1", [utilisateurId]); // supprime aussi ses jetons
  await pool.end();
});

it("n'accepte qu'un seul de deux marquages simultanés du même refresh token", async () => {
  const id = randomUUID();
  const maintenant = new Date();
  await refresh.enregistrer({
    id, familleId: randomUUID(), utilisateurId, empreinte: id.replaceAll("-", "").repeat(2),
    expireLe: new Date(maintenant.getTime() + 60_000), utiliseLe: null, revoqueLe: null,
  });

  const resultats = await Promise.all([refresh.marquerUtilise(id, maintenant), refresh.marquerUtilise(id, maintenant)]);

  expect(resultats.filter(Boolean)).toHaveLength(1);
});
