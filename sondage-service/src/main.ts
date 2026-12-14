import { randomUUID } from "node:crypto";
import { CreerSondage } from "./application/creer-sondage";
import { ConsulterSondage } from "./application/consulter-sondage";
import { ListerSondages } from "./application/lister-sondages";
import { ConsulterResultatsSondage } from "./application/consulter-resultats-sondage";
import { Voter } from "./application/voter";
import { construireApp } from "./infrastructure/http/app";
import { SondageRepositoryMemoire } from "./infrastructure/memoire/sondage-repository-memoire";

const associations = {
  existe: async (_id: string) => true,
};

const sondages = new SondageRepositoryMemoire();

const creerSondage = new CreerSondage(
  associations,
  sondages,
  { nouveau: () => randomUUID() },
);
const consulterSondage = new ConsulterSondage(sondages);
const listerSondages = new ListerSondages(sondages);
const consulterResultats = new ConsulterResultatsSondage(sondages);
const voter = new Voter(
  sondages,
  { appartientA: async (_associationId, _utilisateurId) => true },
  { nouveau: () => randomUUID() },
  { maintenant: () => new Date() },
);

// Composition root : le seul endroit qui crée les implémentations concrètes (pool PostgreSQL,
// client Redis, adapters) et les injecte dans les cas d'usage, puis dans l'adapter HTTP.
const app = await construireApp(creerSondage, consulterSondage, listerSondages, consulterResultats, voter);

await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3000) });
