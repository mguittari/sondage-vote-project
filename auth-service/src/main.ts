import { Redis } from "ioredis";
import pg from "pg";
import { Connecter, Deconnecter, DelivreurJetons, Inscrire, Rafraichir } from "./application/cas-usage";
import { HacheurArgon2 } from "./infrastructure/crypto/argon2";
import { FabriqueJetonOpaqueSha256 } from "./infrastructure/crypto/jeton-opaque";
import { EmetteurJwtRs256 } from "./infrastructure/crypto/jwt";
import { construireApp } from "./infrastructure/http/app";
import { RefreshTokenRepositoryPostgres, UtilisateurRepositoryPostgres } from "./infrastructure/postgres/repositories-postgres";
import { LimiteurDebitRedis } from "./infrastructure/redis/limiteur-debit-redis";
import { GenerateurUuid, HorlogeSysteme, RolesParConfiguration } from "./infrastructure/systeme/systeme";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const utilisateurs = new UtilisateurRepositoryPostgres(pool);
const refresh = new RefreshTokenRepositoryPostgres(pool);
const hacheur = new HacheurArgon2();
const ids = new GenerateurUuid();
const horloge = new HorlogeSysteme();
const opaques = new FabriqueJetonOpaqueSha256();
// Une seule paire de clés par démarrage, partagée par la connexion et le JWKS.
const emetteur = await EmetteurJwtRs256.generer({ emetteur: "auth-service", audience: "sondage-service" });
const jetons = new DelivreurJetons(emetteur, opaques, refresh, ids);

// enableOfflineQueue: false : si Redis est injoignable, la connexion échoue tout de suite (500)
// au lieu d'attendre ; on préfère refuser une connexion plutôt que la laisser passer sans limite.
const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { enableOfflineQueue: false, maxRetriesPerRequest: 1 });

const app = await construireApp(
  {
    inscrire: new Inscrire(utilisateurs, hacheur, ids, new RolesParConfiguration(process.env.ROLES_ADMIN)),
    connecter: new Connecter(utilisateurs, hacheur, jetons, ids, horloge),
    rafraichir: new Rafraichir(utilisateurs, opaques, refresh, jetons, horloge),
    deconnecter: new Deconnecter(opaques, refresh, horloge),
  },
  () => emetteur.jwks(),
  new LimiteurDebitRedis(redis, "connexion", Number(process.env.LIMITE_CONNEXION_PAR_MINUTE ?? 5), 60_000),
);

redis.on("error", erreur => app.log.warn({ err: erreur }, "Redis indisponible : connexions refusées"));

await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3001) });
