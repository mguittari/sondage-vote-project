import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ErreurDomaine } from "../../domain/erreurs";
import { PeriodeInvalide } from "../../domain/PeriodeSondage";
import {
  BulletinVide,
  ChoixEnDouble,
  ChoixUniqueDepasse,
  DejaVote,
  OptionInconnue,
  OptionsEnDouble,
  OptionsInsuffisantes,
  QuestionVide,
  SondageClos,
  SondageDejaClos,
  SondageHorsPeriode,
} from "../../domain/sondage";
import { ConflitDEcriture, SondageIntrouvable } from "../../application/erreurs";
import { AssociationIntrouvable } from "../../application/creer-sondage";
import { ClotureReservee } from "../../application/cloturer-sondage";
import { RoleInsuffisant } from "../../application/demandeur";
import { RequeteSondagesInvalide } from "../../application/lister-sondages";
import { MembreRequis } from "../../application/voter";
import { EntreeInvalide } from "./schemas";

// Problem Details (RFC 9457) : le client réagit au `type`, stable, construit depuis le `code`.
export const TYPE_BASE = "https://exemple.fr/problemes/";

interface Probleme {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance: string;
  erreurs?: { champ: string; message: string }[];
}

type ClasseErreur = abstract new (...args: never[]) => ErreurDomaine;

// LA table de correspondance : seul endroit du service où une erreur devient un statut HTTP.
// Le domaine et l'application ne connaissent pas HTTP ; c'est l'adapter qui traduit.
export const CORRESPONDANCES = new Map<ClasseErreur, { status: number; title: string }>([
  // 400 : la requête est lisible mais un paramètre a une forme invalide
  [RequeteSondagesInvalide, { status: 400, title: "Requête de sondages invalide" }],
  // 404 : la ressource désignée par l'URL n'existe pas
  [SondageIntrouvable, { status: 404, title: "Sondage introuvable" }],
  // 403 : le demandeur est authentifié mais n'a pas le droit d'agir sur cette ressource
  [RoleInsuffisant, { status: 403, title: "Rôle insuffisant" }],
  [ClotureReservee, { status: 403, title: "Clôture réservée" }],
  // Le votant est le demandeur authentifié (TP-04) : ce n'est plus une valeur du corps, d'où 403.
  [MembreRequis, { status: 403, title: "Membre requis" }],
  // 409 : demande valable, mais l'état actuel du sondage l'empêche
  [SondageHorsPeriode, { status: 409, title: "Sondage fermé" }],
  [SondageClos, { status: 409, title: "Sondage clos" }],
  [SondageDejaClos, { status: 409, title: "Sondage déjà clos" }],
  [DejaVote, { status: 409, title: "Vote déjà enregistré" }],
  [ConflitDEcriture, { status: 409, title: "Écriture concurrente" }],
  // 422 : requête bien formée, mais qui enfreint une règle métier
  [QuestionVide, { status: 422, title: "Question vide" }],
  [OptionsInsuffisantes, { status: 422, title: "Options insuffisantes" }],
  [OptionsEnDouble, { status: 422, title: "Options en double" }],
  [PeriodeInvalide, { status: 422, title: "Période invalide" }],
  [AssociationIntrouvable, { status: 422, title: "Association introuvable" }],
  [BulletinVide, { status: 422, title: "Bulletin vide" }],
  [OptionInconnue, { status: 422, title: "Option inconnue" }],
  [ChoixEnDouble, { status: 422, title: "Choix en double" }],
  [ChoixUniqueDepasse, { status: 422, title: "Choix unique dépassé" }],
]);

function envoyer(reply: FastifyReply, probleme: Probleme) {
  return reply.code(probleme.status).type("application/problem+json").send(probleme);
}

function erreurInterne(erreur: unknown, req: FastifyRequest, reply: FastifyReply) {
  // La trace part dans les logs du service, jamais dans la réponse.
  req.log.error({ err: erreur }, "Erreur inattendue");
  return envoyer(reply, {
    type: `${TYPE_BASE}erreur-interne`,
    title: "Erreur interne",
    status: 500,
    instance: req.url,
  });
}

/** À appeler une seule fois, dans construireApp, avant de déclarer les routes. */
export function enregistrerGestionnaireErreurs(app: FastifyInstance): void {
  app.setErrorHandler((erreur: FastifyError | Error, req, reply) => {
    // 1. Schéma Zod non respecté (partie B) : un seul 400, détail par champ.
    if (erreur instanceof EntreeInvalide) {
      return envoyer(reply, {
        type: `${TYPE_BASE}entree-invalide`,
        title: "Entrée invalide",
        status: 400,
        detail: "Un ou plusieurs champs ne respectent pas le contrat",
        instance: req.url,
        erreurs: erreur.erreurs,
      });
    }

    // 2. Erreur de domaine ou d'application : statut lu dans la table.
    if (erreur instanceof ErreurDomaine) {
      const correspondance = CORRESPONDANCES.get(erreur.constructor as ClasseErreur);
      // Une erreur métier absente de la table est un oubli de développeur : 500 et log.
      if (!correspondance) return erreurInterne(erreur, req, reply);
      return envoyer(reply, {
        type: TYPE_BASE + erreur.code,
        title: correspondance.title,
        status: correspondance.status,
        detail: erreur.message,
        instance: req.url,
      });
    }

    // 3. Erreur levée par Fastify avant la route (JSON mal formé, corps trop gros,
    //    Content-Type non géré) : elle porte déjà un statut 4xx.
    const statut = "statusCode" in erreur ? erreur.statusCode : undefined;
    if (statut !== undefined && statut >= 400 && statut < 500) {
      return envoyer(reply, {
        type: `${TYPE_BASE}requete-invalide`,
        title: "Requête invalide",
        status: statut,
        detail: erreur.message,
        instance: req.url,
      });
    }

    // 4. Tout le reste est un bug : 500 générique.
    return erreurInterne(erreur, req, reply);
  });

  app.setNotFoundHandler((req, reply) =>
    envoyer(reply, {
      type: `${TYPE_BASE}route-inconnue`,
      title: "Route inconnue",
      status: 404,
      detail: `Aucune route ${req.method} ${req.url.split("?")[0]}`,
      instance: req.url,
    }),
  );
}
