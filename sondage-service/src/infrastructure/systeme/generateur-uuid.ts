import { randomUUID } from "node:crypto";
import type { GenerateurId } from "../../application/ports";


export class GenerateurUuid implements GenerateurId {
  nouveau(): string {
    return randomUUID();
  }
}
