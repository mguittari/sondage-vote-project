import Fastify, { type FastifyInstance } from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { fileURLToPath } from "node:url";
import type { JSONWebKeySet } from "jose";
import type { Connecter, Deconnecter, Inscrire, Rafraichir } from "../../application/cas-usage";
import {
  EmailDejaUtilise,
  EmailInvalide,
  ErreurAuth,
  IdentifiantsInvalides,
  RefreshInvalide,
  ReutilisationDetectee,
} from "../../domain/modele";
import { limiterDebit } from "./limiter-debit";
import type { LimiteurDebit } from "./limiteur-debit";
import { EntreeInvalide, SchemaConnexion, SchemaInscription, SchemaRefresh, valider } from "./schemas";

export interface CasUsageAuth {
  inscrire: Inscrire;
  connecter: Connecter;
  rafraichir: Rafraichir;
  deconnecter: Deconnecter;
}

const TYPE_BASE = "https://exemple.fr/problemes/";
// Une erreur oubliée ici donne 400.
const STATUTS = new Map<Function, number>([
  [EmailInvalide, 422],
  [EmailDejaUtilise, 409],
  [IdentifiantsInvalides, 401],
  [RefreshInvalide, 401],
  [ReutilisationDetectee, 401],
]);
const CONTRAT = fileURLToPath(new URL("../../../openapi.yaml", import.meta.url));

/** Construit l'application sans la démarrer, pour la tester sans ouvrir de port. */
export async function construireApp(
  cas: CasUsageAuth,
  jwks: () => JSONWebKeySet,
  limiteurConnexion: LimiteurDebit,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });
  await app.register(swagger, { mode: "static", specification: { path: CONTRAT, baseDir: "" } });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  // Toute erreur ressort en Problem Details (RFC 9457). Une erreur imprévue donne un 500 sans détail interne.
  app.setErrorHandler((erreur: Error & { statusCode?: number }, req, reply) => {
    const probleme =
      erreur instanceof EntreeInvalide
        ? { type: `${TYPE_BASE}entree-invalide`, title: erreur.message, status: 400, erreurs: erreur.erreurs }
        : erreur instanceof ErreurAuth
          ? { type: TYPE_BASE + erreur.code, title: erreur.message, status: STATUTS.get(erreur.constructor) ?? 400 }
          : erreur.statusCode && erreur.statusCode < 500
            ? { type: `${TYPE_BASE}requete-invalide`, title: erreur.message, status: erreur.statusCode }
            : (req.log.error(erreur), { type: `${TYPE_BASE}erreur-interne`, title: "Erreur interne", status: 500 });
    return reply.code(probleme.status).type("application/problem+json").send({ ...probleme, instance: req.url });
  });

  app.get("/sante", async () => ({ statut: "ok" }));

  app.post("/auth/inscription", async (req, reply) => {
    const u = await cas.inscrire.executer(valider(SchemaInscription, req.body));
    return reply.code(201).send({ id: u.id, email: u.email.valeur, role: u.role });
  });

  app.post("/auth/connexion", { onRequest: limiterDebit(limiteurConnexion) }, async (req, reply) => {
    const jetons = await cas.connecter.executer(valider(SchemaConnexion, req.body));
    return reply.header("Cache-Control", "no-store").send(jetons);
  });

  app.post("/auth/rafraichissement", async (req, reply) => {
    const jetons = await cas.rafraichir.executer(valider(SchemaRefresh, req.body).refreshToken);
    return reply.header("Cache-Control", "no-store").send(jetons);
  });

  app.post("/auth/deconnexion", async (req, reply) => {
    await cas.deconnecter.executer(valider(SchemaRefresh, req.body).refreshToken);
    return reply.code(204).send();
  });

  // Clés publiques seulement : les autres services vérifient les jetons sans nous rappeler.
  app.get("/.well-known/jwks.json", async () => jwks());

  return app;
}
