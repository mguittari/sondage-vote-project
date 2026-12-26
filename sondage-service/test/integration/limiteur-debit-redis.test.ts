// L'adapter Redis du limiteur contre un vrai Redis (docker compose up -d redis).
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, describe, expect, it } from "vitest";
import { LimiteurDebitRedis } from "../../src/infrastructure/redis/limiteur-debit-redis";

const url = process.env.REDIS_URL ?? "redis://localhost:6379";
// Deux connexions distinctes, comme deux instances du service.
const redisA = new Redis(url);
const redisB = new Redis(url);
// Clé unique par test : on ne touche pas aux autres compteurs de Redis.
const cle = () => randomUUID();

afterAll(async () => {
  await Promise.all([redisA.quit(), redisB.quit()]);
});

describe("LimiteurDebitRedis (sondage-service)", () => {
  it("autorise jusqu'à la limite, puis refuse avec le délai restant", async () => {
    const limiteur = new LimiteurDebitRedis(redisA, "test", 5, 60_000);
    const c = cle();
    for (let i = 1; i <= 5; i++) {
      expect(await limiteur.consommer(c)).toMatchObject({ autorisee: true, limite: 5, restantes: 5 - i });
    }
    const refus = await limiteur.consommer(c);
    expect(refus).toMatchObject({ autorisee: false, restantes: 0 });
    expect(refus.reessayerDansSecondes).toBeGreaterThan(0);
    expect(refus.reessayerDansSecondes).toBeLessThanOrEqual(60);
  });

  it("deux instances partagent le même compteur", async () => {
    const instanceA = new LimiteurDebitRedis(redisA, "test", 2, 60_000);
    const instanceB = new LimiteurDebitRedis(redisB, "test", 2, 60_000);
    const c = cle();
    expect((await instanceA.consommer(c)).autorisee).toBe(true);
    expect((await instanceB.consommer(c)).autorisee).toBe(true);
    expect((await instanceA.consommer(c)).autorisee).toBe(false);
  });

  it("préfixe la clé par rl_k8 et lui donne la durée de la fenêtre", async () => {
    const c = cle();
    await new LimiteurDebitRedis(redisA, "test", 5, 60_000).consommer(c);
    const ttl = await redisA.pttl(`rl_k8:test:${c}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });

  it("des requêtes simultanées ne dépassent pas la limite (atomicité)", async () => {
    const limiteur = new LimiteurDebitRedis(redisA, "test", 5, 60_000);
    const c = cle();
    const decisions = await Promise.all(Array.from({ length: 20 }, () => limiteur.consommer(c)));
    expect(decisions.filter(d => d.autorisee)).toHaveLength(5);
  });

  it("repart à zéro à la fenêtre suivante", async () => {
    const limiteur = new LimiteurDebitRedis(redisA, "test", 1, 1_000);
    const c = cle();
    await limiteur.consommer(c);
    expect((await limiteur.consommer(c)).autorisee).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 1_100));
    expect((await limiteur.consommer(c)).autorisee).toBe(true);
  });
});
