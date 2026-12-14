import Fastify, { type FastifyInstance } from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { fileURLToPath } from "node:url";
import { CreerSondage } from "../../application/creer-sondage";
import { ConsulterSondage } from "../../application/consulter-sondage";
import { ListerSondages } from "../../application/lister-sondages";
import { ConsulterResultatsSondage } from "../../application/consulter-resultats-sondage";
import { Voter } from "../../application/voter";
import type { Sondage } from "../../domain/sondage";
import { PeriodeSondage } from "../../domain/PeriodeSondage";
import { enregistrerGestionnaireErreurs } from "./gestionnaire-erreurs";
import {
  SchemaListeSondagesQuery,
  SchemaNouveauSondage,
  SchemaNouveauVote,
  SchemaParametresSondage,
  valider,
} from "./schemas";

const CONTRAT = fileURLToPath(new URL("../../../openapi.yaml", import.meta.url));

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
  };
}

// Adapter HTTP entrant : il traduit HTTP <-> cas d'usage, rien de plus.
// Les routes n'interceptent aucune erreur et ne choisissent aucun statut d'erreur :
// toute erreur remonte au gestionnaire unique (gestionnaire-erreurs.ts).
export async function construireApp(
  creerSondage: Pick<CreerSondage, "executer">,
  consulterSondage: Pick<ConsulterSondage, "executer">,
  listerSondages: Pick<ListerSondages, "executer">,
  consulterResultats: Pick<ConsulterResultatsSondage, "executer">,
  voter: Pick<Voter, "executer">,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  enregistrerGestionnaireErreurs(app);

  await app.register(swagger, { mode: "static", specification: { path: CONTRAT, baseDir: "" } });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.get("/sante", async () => ({ statut: "ok" }));

  app.get("/sondages", async (request, reply) => {
    const requete = valider(SchemaListeSondagesQuery, request.query);
    const page = await listerSondages.executer(requete);
    return reply.status(200).send({
      sondages: page.sondages.map(representer),
      prochainCurseur: page.prochainCurseur,
    });
  });

  app.post("/sondages", async (request, reply) => {
    const corps = valider(SchemaNouveauSondage, request.body);
    const sondage = await creerSondage.executer({
      ...corps,
      periode: new PeriodeSondage(new Date(corps.periode.debut), new Date(corps.periode.fin)),
    });
    return reply
      .header("Location", `/sondages/${sondage.id}`)
      .status(201)
      .send(representer(sondage));
  });

  app.get("/sondages/:id", async (request, reply) => {
    const { id } = valider(SchemaParametresSondage, request.params);
    const sondage = await consulterSondage.executer(id);
    return reply.status(200).send(representer(sondage));
  });

  app.get("/sondages/:id/resultats", async (request, reply) => {
    const { id } = valider(SchemaParametresSondage, request.params);
    const resultats = await consulterResultats.executer(id);
    return reply.status(200).send(resultats);
  });

  app.post("/sondages/:id/votes", async (request, reply) => {
    const { id } = valider(SchemaParametresSondage, request.params);
    const corps = valider(SchemaNouveauVote, request.body);
    const vote = await voter.executer({ sondageId: id, votantId: corps.votantId, choix: corps.options });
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

  return app;
}
