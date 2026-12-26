import { LimiteurDebitMemoire } from "../../src/infrastructure/memoire/limiteur-debit-memoire";

/** Limiteur assez large pour ne jamais gêner les tests qui ne portent pas sur lui. */
export const limiteurDeTest = () => new LimiteurDebitMemoire(1_000, 60_000);
