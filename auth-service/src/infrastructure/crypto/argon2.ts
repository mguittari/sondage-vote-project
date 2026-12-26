import { hash, verify } from "@node-rs/argon2";
import type { HacheurMotDePasse } from "../../application/ports";

export class HacheurArgon2 implements HacheurMotDePasse {
  /** Hache avec Argon2id. Le sel est inclus dans le résultat. */
  hacher(motDePasse: string) { return hash(motDePasse); }
  /** Compare un mot de passe à son hash. */
  verifier(h: string, motDePasse: string) { return verify(h, motDePasse); }
}
