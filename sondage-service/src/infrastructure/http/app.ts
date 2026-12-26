import Fastify, { type FastifyInstance } from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { fileURLToPath } from "node:url";
import { CreerSondage } from "../../application/creer-sondage";
import { ConsulterSondage } from "../../application/consulter-sondage";
import { ListerSondages } from "../../application/lister-sondages";
import { CloturerSondage } from "../../application/cloturer-sondage";
import { ConsulterResultatsSondage } from "../../application/consulter-resultats-sondage";
import { Voter } from "../../application/voter";
import type { Demandeur } from "../../application/demandeur";
import type { Sondage } from "../../domain/sondage";
import { PeriodeSondage } from "../../domain/PeriodeSondage";
import { JetonInvalide, type VerificateurJeton } from "../auth/verificateur-jeton";
import { enregistrerGestionnaireErreurs, TYPE_BASE } from "./gestionnaire-erreurs";
import { limiterDebit } from "./limiter-debit";
import type { LimiteurDebit } from "./limiteur-debit";
import { calculerEtag, etagCorrespond } from "./etag";
import {
  SchemaListeSondagesQuery,
  SchemaNouveauSondage,
  SchemaNouveauVote,
  SchemaParametresSondage,
  valider,
} from "./schemas";

const CONTRAT = fileURLToPath(new URL("../../../openapi.yaml", import.meta.url));

declare module "fastify" {
  interface FastifyRequest {
    /** Renseigné sur toutes les routes protégées, avant leur exécution. */
    demandeur: Demandeur;
  }
}

function representer(sondage: Sondage) {
  return {
    id: sondage.id,
    question: sondage.question,
    options: sondage.options,
    mode: sondage.mode,
    periode: {
      debut: sondage.periode.dateDebut.toISOString(),
      fin: sondage.periode.dateFin.toISOString(),
    },
    associationId: sondage.associationId,
    createurId: sondage.createurId,
    closLe: sondage.closLe?.toISOString() ?? null,
  };
}

// Adapter HTTP entrant : il traduit HTTP <-> cas d'usage, rien de plus.
// Les routes n'interceptent aucune erreur et ne choisissent aucun statut d'erreur :
// toute erreur remonte au gestionnaire unique (gestionnaire-erreurs.ts), sauf le jeton
// invalide (401 et WWW-Authenticate), traité dans le bloc des routes protégées.
export async function construireApp(
  creerSondage: Pick<CreerSondage, "executer">,
  verificateur: Pick<VerificateurJeton, "verifier">,
  consulterSondage: Pick<ConsulterSondage, "executer">,
  listerSondages: Pick<ListerSondages, "executer">,
  consulterResultats: Pick<ConsulterResultatsSondage, "executer">,
  voter: Pick<Voter, "executer">,
  cloturerSondage: Pick<CloturerSondage, "executer">,
  limiteurApi: LimiteurDebit,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  enregistrerGestionnaireErreurs(app);

  await app.register(swagger, { mode: "static", specification: { path: CONTRAT, baseDir: "" } });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.get("/sante", async () => ({ statut: "ok" }));

  // Toute route déclarée dans ce bloc exige un jeton valide, vérifié avant même de lire le corps.
  app.decorateRequest("demandeur", null as unknown as Demandeur);
  await app.register(async (protege) => {
    // Avant la vérification du jeton : les 401 comptent aussi.
    protege.addHook("onRequest", limiterDebit(limiteurApi));
    protege.addHook("onRequest", async (request) => {
      request.demandeur = await verificateur.verifier(request.headers.authorization);
    });

    protege.setErrorHandler((erreur, request, reply) => {
      const refus = (status: number, code: string, title: string, detail: string) =>
        reply.code(status).type("application/problem+json")
          .send({ type: TYPE_BASE + code, title, status, detail, instance: request.url });

      if (erreur instanceof JetonInvalide) {
        reply.header("WWW-Authenticate", "Bearer");
        return refus(401, "jeton-invalide", "Jeton invalide", erreur.message);
      }
      throw erreur; // remonte au gestionnaire unique : les 403 métier sont dans sa table
    });

    protege.get("/sondages", async (request, reply) => {
      const requete = valider(SchemaListeSondagesQuery, request.query);
      const page = await listerSondages.executer(requete);
      return reply.status(200).send({
        sondages: page.sondages.map(representer),
        prochainCurseur: page.prochainCurseur,
      });
    });

    protege.post("/sondages", async (request, reply) => {
      const corps = valider(SchemaNouveauSondage, request.body);
      const sondage = await creerSondage.executer({
        ...corps,
        periode: new PeriodeSondage(new Date(corps.periode.debut), new Date(corps.periode.fin)),
      }, request.demandeur);
      return reply
        .header("Location", `/sondages/${sondage.id}`)
        .status(201)
        .send(representer(sondage));
    });

    protege.get("/sondages/:id", async (request, reply) => {
      const { id } = valider(SchemaParametresSondage, request.params);
      const sondage = await consulterSondage.executer(id);
      return reply.status(200).send(representer(sondage));
    });

    protege.get("/sondages/:id/resultats", async (request, reply) => {
      const { id } = valider(SchemaParametresSondage, request.params);
      const resultats = await consulterResultats.executer(id);
      // Cache HTTP : le client garde sa copie mais revalide à chaque fois (no-cache).
      // Si son ETag est encore le bon, 304 sans corps : seuls les en-têtes transitent.
      const corps = JSON.stringify(resultats);
      const etag = calculerEtag(corps);
      reply.header("ETag", etag).header("Cache-Control", "no-cache");
      if (etagCorrespond(request.headers["if-none-match"], etag)) return reply.status(304).send();
      return reply.status(200).type("application/json; charset=utf-8").send(corps);
    });

    protege.post("/sondages/:id/votes", async (request, reply) => {
      const { id } = valider(SchemaParametresSondage, request.params);
      const corps = valider(SchemaNouveauVote, request.body);
      const vote = await voter.executer({ sondageId: id, choix: corps.options }, request.demandeur);
      return reply
        .header("Location", `/sondages/${id}/votes/${vote.id}`)
        .status(201)
        .send({
          id: vote.id,
          votantId: vote.votantId,
          options: vote.options,
          le: vote.le.toISOString(),
        });
    });

    // Action sur la ressource, sans corps : le demandeur vient du jeton, la date de l'horloge.
    protege.post("/sondages/:id/cloture", async (request, reply) => {
      const { id } = valider(SchemaParametresSondage, request.params);
      const sondage = await cloturerSondage.executer(id, request.demandeur);
      return reply.status(200).send(representer(sondage));
    });
  });

  return app;
}
