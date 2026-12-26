import { createHash, randomBytes } from "node:crypto";
import type { FabriqueJetonOpaque } from "../../application/ports";

export class FabriqueJetonOpaqueSha256 implements FabriqueJetonOpaque {
  /** Tire 32 octets au hasard et renvoie la valeur avec son empreinte. */
  nouveau() {
    const valeur = randomBytes(32).toString("base64url");
    return { valeur, empreinte: this.empreinte(valeur) };
  }
  /** SHA-256 suffit ici : contrairement à un mot de passe, 32 octets aléatoires ne se devinent pas. */
  empreinte(valeur: string) { return createHash("sha256").update(valeur).digest("hex"); }
}
