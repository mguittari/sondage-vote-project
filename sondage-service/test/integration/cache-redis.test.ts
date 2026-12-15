// L'adapter Redis contre un vrai Redis (docker compose up -d redis).
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, describe, expect, it } from "vitest";
import { CacheRedis } from "../../src/infrastructure/cache/cache-redis";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
const cache = new CacheRedis(redis);
// Clés uniques par exécution : le test ne touche pas aux autres données de Redis.
const cle = () => `test_cache:${randomUUID()}`;

afterAll(async () => {
  await redis.quit();
});

describe("CacheRedis", () => {
  it("relit ce qu'il a écrit, avec la durée de vie demandée", async () => {
    const c = cle();
    await cache.ecrire(c, '{"nombreVotes":3}', 60);

    expect(await cache.lire(c)).toBe('{"nombreVotes":3}');
    const ttl = await redis.ttl(c);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
    await cache.supprimer(c);
  });

  it("renvoie null pour une clé absente ou supprimée", async () => {
    const c = cle();
    expect(await cache.lire(c)).toBeNull();
    await cache.ecrire(c, "valeur", 60);
    await cache.supprimer(c);
    expect(await cache.lire(c)).toBeNull();
  });

  it("l'entrée disparaît une fois le TTL écoulé", async () => {
    const c = cle();
    await cache.ecrire(c, "valeur", 1);
    await new Promise(resolve => setTimeout(resolve, 1_100));
    expect(await cache.lire(c)).toBeNull();
  });
});
