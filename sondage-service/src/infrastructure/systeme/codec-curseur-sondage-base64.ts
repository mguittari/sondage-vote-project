import { Buffer } from "node:buffer";
import type { CodecCurseurSondage, PositionCurseurSondage } from "../../application/ports";
import { RequeteSondagesInvalide } from "../../application/lister-sondages";

export class CodecCurseurSondageBase64 implements CodecCurseurSondage {
  encoder(position: PositionCurseurSondage): string {
    return Buffer.from(JSON.stringify({
      debut: position.debut.toISOString(),
      id: position.id,
    })).toString("base64url");
  }

  decoder(curseur: string): PositionCurseurSondage {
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
}
