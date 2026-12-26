import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { ErreurDomaine } from "../../src/domain/erreurs";
import { ErreurApplication } from "../../src/application/erreurs";
import {
  CORRESPONDANCES,
  enregistrerGestionnaireErreurs,
} from "../../src/infrastructure/http/gestionnaire-erreurs";

// Toutes les classes d'erreur exportées par domain/ et application/, trouvées en lisant les fichiers :
// une erreur ajoutée demain sans entrée dans la table fera échouer ce test.
async function classesErreurExportees(): Promise<Function[]> {
  const classes: Function[] = [];
  for (const dossier of ["domain", "application"]) {
    const url = new URL(`../../src/${dossier}/`, import.meta.url);
    for (const fichier of readdirSync(fileURLToPath(url)).filter((f) => f.endsWith(".ts"))) {
      const module: Record<string, unknown> = await import(pathToFileURL(fileURLToPath(new URL(fichier, url))).href);
      for (const valeur of Object.values(module)) {
        if (typeof valeur === "function" && valeur.prototype instanceof ErreurDomaine) classes.push(valeur);
      }
    }
  }
  return classes.filter((c) => c !== ErreurApplication); // classe abstraite, jamais levée
}

class ErreurOubliee extends ErreurDomaine {
  readonly code = "erreur-oubliee";
}

async function appDeTest() {
  const app = Fastify({ logger: false });
  enregistrerGestionnaireErreurs(app);
  app.post("/echo", async (req) => req.body);
  app.get("/oubli", async () => { throw new ErreurOubliee("pas dans la table"); });
  return app;
}

describe("gestionnaire d'erreurs", () => {
  it("la table couvre chaque erreur de domaine et d'application", async () => {
    const classes = await classesErreurExportees();
    expect(classes.length).toBeGreaterThan(10);
    const absentes = classes.filter((c) => !CORRESPONDANCES.has(c as never)).map((c) => c.name);
    expect(absentes).toEqual([]);
  });

  it("répond 400 problem+json à un JSON mal formé", async () => {
    const app = await appDeTest();
    const r = await app.inject({
      method: "POST",
      url: "/echo",
      headers: { "content-type": "application/json" },
      payload: '{"question": ',
    });
    expect(r.statusCode).toBe(400);
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json()).toMatchObject({
      type: "https://exemple.fr/problemes/requete-invalide",
      status: 400,
      instance: "/echo",
    });
  });

  it("répond 404 problem+json à une route inconnue", async () => {
    const app = await appDeTest();
    const r = await app.inject({ method: "GET", url: "/nulle-part?x=1" });
    expect(r.statusCode).toBe(404);
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json()).toMatchObject({
      type: "https://exemple.fr/problemes/route-inconnue",
      status: 404,
      instance: "/nulle-part?x=1",
    });
  });

  it("traite une erreur de domaine absente de la table comme une erreur interne", async () => {
    const app = await appDeTest();
    const r = await app.inject({ method: "GET", url: "/oubli" });
    expect(r.statusCode).toBe(500);
    expect(r.json()).toEqual({
      type: "https://exemple.fr/problemes/erreur-interne",
      title: "Erreur interne",
      status: 500,
      instance: "/oubli",
    });
  });
});
