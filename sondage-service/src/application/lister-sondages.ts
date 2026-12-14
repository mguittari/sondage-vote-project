import { Buffer } from "node:buffer";
import type { Sondage } from "../domain/sondage";
import { ErreurApplication } from "./erreurs";
import type { PositionCurseurSondage, SondageRepository } from "./ports";

export class RequeteSondagesInvalide extends ErreurApplication {
  readonly code = "requete-sondages-invalide";
  constructor(message: string) { super(message); }
}

export interface PageSondages {
  sondages: Sondage[];
  prochainCurseur: string | null;
}

export class ListerSondages {
  constructor(private readonly sondages: Pick<SondageRepository, "listerParAssociation">) {}

  async executer(commande: {
    associationId: string;
    limite?: number;
    curseur?: string;
  }): Promise<PageSondages> {
    const limite = commande.limite ?? 20;
    if (commande.associationId.trim() === "") {
      throw new RequeteSondagesInvalide("Le paramètre associationId est obligatoire");
    }
    if (!Number.isInteger(limite) || limite < 1 || limite > 100) {
      throw new RequeteSondagesInvalide("Le paramètre limite doit être compris entre 1 et 100");
    }
    const position = commande.curseur === undefined ? undefined : decoderCurseur(commande.curseur);

    const resultats = await this.sondages.listerParAssociation(commande.associationId, position, limite + 1);
    const aUnePageSuivante = resultats.length > limite;
    const page = resultats.slice(0, limite);
    return {
      sondages: page,
      prochainCurseur: aUnePageSuivante ? encoderCurseur(page[page.length - 1]) : null,
    };
  }
}

function encoderCurseur(sondage: Sondage): string {
  return Buffer.from(JSON.stringify({
    debut: sondage.periode.dateDebut.toISOString(),
    id: sondage.id,
  })).toString("base64url");
}

function decoderCurseur(curseur: string): PositionCurseurSondage {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(curseur)) throw new Error("Jeton mal formé");
    const valeur: unknown = JSON.parse(Buffer.from(curseur, "base64url").toString("utf8"));
    if (typeof valeur !== "object" || valeur === null ||
        typeof (valeur as { debut?: unknown }).debut !== "string" ||
        typeof (valeur as { id?: unknown }).id !== "string") {
      throw new Error("Position mal formée");
    }
    const { debut, id } = valeur as { debut: string; id: string };
    const date = new Date(debut);
    if (Number.isNaN(date.getTime()) || date.toISOString() !== debut ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error("Position invalide");
    }
    return { debut: date, id };
  } catch {
    throw new RequeteSondagesInvalide("Le paramètre curseur est invalide");
  }
}
