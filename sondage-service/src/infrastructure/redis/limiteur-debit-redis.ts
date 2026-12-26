import type { Redis } from "ioredis";
import { decider, type DecisionDebit, type LimiteurDebit } from "../http/limiteur-debit";

// Redis exécute un script Lua d'un seul tenant : jamais de compteur sans expiration,
// ni de requête concurrente entre l'incrément et la lecture.
const SCRIPT = `
local compteur = redis.call("INCR", KEYS[1])
if compteur == 1 then redis.call("PEXPIRE", KEYS[1], ARGV[1]) end
return { compteur, redis.call("PTTL", KEYS[1]) }
`;

/** Fenêtre fixe dans Redis, partagée entre les instances du service. */
export class LimiteurDebitRedis implements LimiteurDebit {
  constructor(
    private readonly redis: Redis,
    private readonly prefixe: string,
    private readonly limite: number,
    private readonly fenetreMs: number,
  ) {}

  async consommer(cle: string): Promise<DecisionDebit> {
    // Préfixe commun (rl = rate limit) : distingue les clés de limitation des autres clés Redis, comme le cache.
    const [compteur, resteMs] = (await this.redis.eval(
      SCRIPT, 1, `rl_k8:${this.prefixe}:${cle}`, this.fenetreMs,
    )) as [number, number];
    return decider(this.limite, compteur, resteMs);
  }
}
