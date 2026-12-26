import type { FastifyReply, FastifyRequest } from "fastify";
import type { LimiteurDebit } from "./limiteur-debit";

/** Hook onRequest : limite par adresse IP, avant l'authentification et la lecture du corps. */
export function limiterDebit(limiteur: LimiteurDebit) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const decision = await limiteur.consommer(req.ip);
    reply.header("RateLimit-Limit", decision.limite).header("RateLimit-Remaining", decision.restantes);
    if (decision.autorisee) return;
    return reply
      .code(429)
      .header("Retry-After", decision.reessayerDansSecondes)
      .type("application/problem+json")
      .send({
        type: "https://exemple.fr/problemes/trop-de-requetes",
        title: "Trop de requêtes",
        status: 429,
        detail: `Limite de ${decision.limite} requêtes atteinte, réessayer dans ${decision.reessayerDansSecondes} s`,
        instance: req.url,
      });
  };
}
