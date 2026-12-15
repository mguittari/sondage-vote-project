import { CodecCurseurSondageBase64 } from "./infrastructure/systeme/codec-curseur-sondage-base64";
import { CloturerSondage } from "./application/cloturer-sondage";
import { PublieurEvenementsRabbitmq } from "./infrastructure/rabbitmq/publieur-evenements-rabbitmq";

import { CacheRedis } from "./infrastructure/cache/cache-redis";
import { ConsulterResultatsEnCache } from "./infrastructure/cache/consulter-resultats-en-cache";
import { SondageRepositoryInvalidant } from "./infrastructure/cache/sondage-repository-invalidant";

import { createRemoteJWKSet } from "jose";
import { Redis } from "ioredis";
import pg from "pg";
import type { AssociationRepository, MembreRepository } from "./application/ports";
import { CreerSondage } from "./application/creer-sondage";
import { ConsulterSondage } from "./application/consulter-sondage";
import { ListerSondages } from "./application/lister-sondages";
import { ConsulterResultatsSondage } from "./application/consulter-resultats-sondage";
import { Voter } from "./application/voter";
import { VerificateurJeton } from "./infrastructure/auth/verificateur-jeton";
import { construireApp } from "./infrastructure/http/app";
import { SondageRepositoryPostgres } from "./infrastructure/postgres/sondage-repository-postgres";
import { GenerateurUuid } from "./infrastructure/systeme/generateur-uuid";
import { HorlogeSysteme } from "./infrastructure/systeme/horloge-systeme";


const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("La variable d'environnement DATABASE_URL est obligatoire");
}
const port = Number(process.env.PORT ?? 3000);

const pool = new pg.Pool({ connectionString: databaseUrl });


// Cache des résultats (TP-06) : activé par défaut, CACHE_RESULTATS=off le coupe pour mesurer sans.
const cacheActif = process.env.CACHE_RESULTATS !== "off";
const ttlResultats = Number(process.env.CACHE_RESULTATS_TTL_SECONDES ?? 60);
// enableOfflineQueue: false : si Redis est injoignable, la commande échoue tout de suite
// au lieu d'attendre ; la lecture repart alors vers la base.
const redis = cacheActif
  ? new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { enableOfflineQueue: false, maxRetriesPerRequest: 1 })
  : null;
const cache = redis ? new CacheRedis(redis) : null;

const sondagesPostgres = new SondageRepositoryPostgres(pool);
// Toutes les écritures (vote, clôture, création) passent par le décorateur qui invalide le cache.
const sondages = cache ? new SondageRepositoryInvalidant(sondagesPostgres, cache) : sondagesPostgres;
const ids = new GenerateurUuid();
const horloge = new HorlogeSysteme();


const associations: AssociationRepository = { existe: async () => true };
const membres: MembreRepository = { appartientA: async () => true };


const publieur = new PublieurEvenementsRabbitmq(process.env.AMQP_URL ?? "amqp://guest:guest@localhost:5672/");
const creerSondage = new CreerSondage(associations, sondages, ids, publieur, horloge);
const consulterSondage = new ConsulterSondage(sondages);
const listerSondages = new ListerSondages(sondages, new CodecCurseurSondageBase64());
const consulterResultatsBase = new ConsulterResultatsSondage(sondages);
const consulterResultats = cache
  ? new ConsulterResultatsEnCache(consulterResultatsBase, cache, ttlResultats)
  : consulterResultatsBase;
const voter = new Voter(sondages, membres, ids, horloge);
const cloturerSondage = new CloturerSondage(sondages, publieur, ids, horloge);


// Clés publiques d'auth-service : chargées au premier jeton, gardées en cache, rechargées si un kid est inconnu.
const jwksUrl = process.env.JWKS_URL ?? "http://localhost:3001/.well-known/jwks.json";
const verificateur = new VerificateurJeton(createRemoteJWKSet(new URL(jwksUrl)));

const app = await construireApp(creerSondage, verificateur, consulterSondage, listerSondages, consulterResultats, voter, cloturerSondage);


app.log.info(cacheActif ? `Cache des résultats actif (TTL ${ttlResultats} s)` : "Cache des résultats désactivé");
redis?.on("error", erreur => app.log.warn({ err: erreur }, "Redis indisponible : lecture depuis la base"));

app.addHook("onClose", async () => {
  await pool.end();
  redis?.disconnect();
});
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} reçu, arrêt du service`);
    void app.close();
  });
}

await app.listen({ host: "0.0.0.0", port });
