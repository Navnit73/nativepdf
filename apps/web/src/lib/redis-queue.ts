import Redis from "ioredis";
import { env } from "./env";

let redisClient: Redis | null = null;

function getRedis(): Redis | null {
  if (!env.redisUrl) return null;
  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
    });
    redisClient.on("error", () => {
      // Fallback handled per call
    });
  }
  return redisClient;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  backend: "redis" | "memory";
}

const memoryWindows = new Map<string, number[]>();

export async function checkRateLimit(
  key: string,
  limitPerMinute: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowMs = 60_000;
  const redis = getRedis();

  if (redis) {
    try {
      const rKey = `npdf:rl:${key}`;
      const minScore = now - windowMs;
      const multi = redis.multi();
      multi.zremrangebyscore(rKey, 0, minScore);
      multi.zadd(rKey, now, `${now}-${Math.random()}`);
      multi.zcard(rKey);
      multi.pexpire(rKey, windowMs);
      const results = await multi.exec();
      const count = Number(results?.[2]?.[1] ?? 1);
      return {
        allowed: count <= limitPerMinute,
        remaining: Math.max(0, limitPerMinute - count),
        resetAt: now + windowMs,
        backend: "redis",
      };
    } catch {
      // Fallback to in-memory window if Redis unavailable
    }
  }

  if (memoryWindows.size > 5000) {
    for (const [k, v] of memoryWindows) if (v[v.length - 1] <= now - windowMs) memoryWindows.delete(k);
  }
  const hits = (memoryWindows.get(key) || []).filter((ts) => ts > now - windowMs);
  hits.push(now);
  memoryWindows.set(key, hits);
  return {
    allowed: hits.length <= limitPerMinute,
    remaining: Math.max(0, limitPerMinute - hits.length),
    resetAt: now + windowMs,
    backend: "memory",
  };
}

export function resetMemoryRateLimits(): void {
  memoryWindows.clear();
}

export function getQueueBackend(): "redis" | "memory" {
  return env.redisUrl ? "redis" : "memory";
}
