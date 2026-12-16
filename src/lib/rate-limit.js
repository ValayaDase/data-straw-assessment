const memoryLimits = global.dataStrawMemoryLimits || new Map();
global.dataStrawMemoryLimits = memoryLimits;

const redisLimiters = global.dataStrawRedisLimiters || new Map();
global.dataStrawRedisLimiters = redisLimiters;

export async function checkRateLimit(key, maximum, windowSeconds) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (redisUrl && redisToken) {
    const { Redis } = await import("@upstash/redis");
    const { Ratelimit } = await import("@upstash/ratelimit");
    const cacheKey = `${maximum}-${windowSeconds}`;
    let limiter = redisLimiters.get(cacheKey);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: new Redis({ url: redisUrl, token: redisToken }),
        limiter: Ratelimit.slidingWindow(maximum, `${windowSeconds} s`),
        prefix: "datastraw:rate-limit",
      });
      redisLimiters.set(cacheKey, limiter);
    }
    const result = await limiter.limit(key);
    return result.success;
  }

  const now = Date.now();
  const current = memoryLimits.get(key);
  if (!current || current.expiresAt <= now) {
    memoryLimits.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return true;
  }

  if (current.count >= maximum) return false;
  current.count += 1;
  return true;
}
