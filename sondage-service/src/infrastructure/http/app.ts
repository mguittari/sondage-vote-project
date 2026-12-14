import Fastify, { type FastifyInstance } from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { fileURLToPath } from "node:url";
import { CreerSondage } from "../../application/creer-sondage";
import { ConsulterSondage } from "../../application/consulter-sondage";
import { ListerSondages, RequeteSondagesInvalide } from "../../application/lister-sondages";
import { ConsulterResultatsSondage } from "../../application/consulter-resultats-sondage";
import { Voter, MembreRequis } from "../../application/voter";
import {
  BulletinVide,
  ChoixEnDouble,
  ChoixUniqueDepasse,
  DejaVote,
  OptionInconnue,
  SondageHorsPeriode,
} from "../../domain/sondage";
import { SondageIntrouvable } from "../../application/erreurs";
import { PeriodeSondage } from "../../domain/PeriodeSondage";


const CONTRAT = fileURLToPath(new URL("../../../openapi.yaml", import.meta.url));



// Adapter HTTP entrant : il traduit HTTP <-> cas d'usage, rien de plus.
// Les cas d'usage lui seront passés en paramètre par la composition root (main.ts).
export async function construireApp(
  creerSondage: Pick<CreerSondage, "executer">,
  consulterSondage?: Pick<ConsulterSondage, "executer">,
  listerSondages?: Pick<ListerSondages, "executer">,
  consulterResultats?: Pick<ConsulterResultatsSondage, "executer">,
  voter?: Pick<Voter, "executer">
): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  await app.register(swagger, { mode: "static", specification: { path: CONTRAT, baseDir: "" } });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  type BodyNouveauSondage = {
  question: string;
  options: string[];
  mode: "unique" | "multiple";
  periode: {
    debut: string;
    fin: string;
  };
  associationId: string;
  createurId: string;
};


  app.get("/sante", async () => ({ statut: "ok" }));

  // écrire ici les routes du contrat OpenAPI pour lesquels on veut générer des routes HTTP

  app.get<{ Querystring: { associationId?: string; limite?: string; curseur?: string } }>("/sondages", async (request, reply) => {
    if (!listerSondages) {
      return reply.status(501).send({ message: "Liste des sondages non configurée" });
    }

    try {
      const page = await listerSondages.executer({
        associationId: request.query.associationId ?? "",
        limite: request.query.limite === undefined ? undefined : Number(request.query.limite),
        curseur: request.query.curseur,
      });
      return reply.status(200).send({
        sondages: page.sondages.map(sondage => ({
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
        })),
        prochainCurseur: page.prochainCurseur,
      });
    } catch (erreur) {
      if (erreur instanceof RequeteSondagesInvalide) {
        return reply.type("application/problem+json").status(400).send({
          type: "about:blank",
          title: "Requête de sondages invalide",
          status: 400,
          detail: erreur.message,
        });
      }
      throw erreur;
    }
  });

  app.post<{ Body: BodyNouveauSondage }>("/sondages", async (request, reply) => {
    const commande = {
  ...request.body,
  periode: new PeriodeSondage(
    new Date(request.body.periode.debut),
    new Date(request.body.periode.fin),
  ),
};

const sondage = await creerSondage.executer(commande);
    reply
      .header("Location", `/sondages/${sondage.id}`)
      .status(201)
      .send({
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
      });
  });

  app.get<{ Params: { id: string } }>("/sondages/:id", async (request, reply) => {
    if (!consulterSondage) {
      return reply.status(501).send({ message: "Consultation des sondages non configurée" });
    }

    try {
      const sondage = await consulterSondage.executer(request.params.id);
      return reply.status(200).send({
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
      });
    } catch (erreur) {
      if (erreur instanceof SondageIntrouvable) {
        return reply.type("application/problem+json").status(404).send({
          type: "about:blank",
          title: "Sondage introuvable",
          status: 404,
          detail: erreur.message,
        });
      }
      throw erreur;
    }
  });

  app.get<{ Params: { id: string } }>("/sondages/:id/resultats", async (request, reply) => {
    if (!consulterResultats) {
      return reply.status(501).send({ message: "Consultation des résultats non configurée" });
    }

    try {
      const resultats = await consulterResultats.executer(request.params.id);
      return reply.status(200).send(resultats);
    } catch (erreur) {
      if (erreur instanceof SondageIntrouvable) {
        return reply.type("application/problem+json").status(404).send({
          type: "about:blank",
          title: "Sondage introuvable",
          status: 404,
          detail: erreur.message,
        });
      }
      throw erreur;
    }
  });

  app.post<{
    Params: { id: string };
    Body: { votantId: string; options: string[] };
  }>("/sondages/:id/votes", async (request, reply) => {
    if (!voter) {
      return reply.status(501).send({ message: "Vote non configuré" });
    }
    if (typeof request.body?.votantId !== "string" ||
        !Array.isArray(request.body.options) ||
        !request.body.options.every(option => typeof option === "string")) {
      return reply.type("application/problem+json").status(400).send({
        type: "about:blank",
        title: "Requête invalide",
        status: 400,
        detail: "Le corps doit contenir votantId et un tableau options de chaînes",
      });
    }

    try {
      const vote = await voter.executer({
        sondageId: request.params.id,
        votantId: request.body.votantId,
        choix: request.body.options,
      });
      return reply
        .header("Location", `/sondages/${request.params.id}/votes/${vote.id}`)
        .status(201)
        .send({
          id: vote.id,
          votantId: vote.votantId,
          options: vote.options,
          le: vote.le.toISOString(),
        });
    } catch (erreur) {
      let status: number;
      let title: string;
      if (erreur instanceof SondageIntrouvable) {
        status = 404;
        title = "Sondage introuvable";
      } else if (erreur instanceof MembreRequis) {
        status = 403;
        title = "Membre requis";
      } else if (erreur instanceof DejaVote || erreur instanceof SondageHorsPeriode) {
        status = 409;
        title = erreur instanceof DejaVote ? "Vote déjà enregistré" : "Sondage fermé";
      } else if (
        erreur instanceof BulletinVide ||
        erreur instanceof OptionInconnue ||
        erreur instanceof ChoixEnDouble ||
        erreur instanceof ChoixUniqueDepasse
      ) {
        status = 422;
        title = "Vote invalide";
      } else {
        throw erreur;
      }
      return reply.type("application/problem+json").status(status).send({
        type: "about:blank",
        title,
        status,
        detail: erreur.message,
      });
    }
  });

  return app;
}
