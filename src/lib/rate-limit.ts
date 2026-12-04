/**
 * In-memory, per-IP rate limiting with a per-minute and a per-day sliding window.
 *
 * Limitation: state lives in the server process. On serverless hosts (Vercel)
 * every warm instance keeps its own counters, so limits apply per instance.
 * For a strict global limit, back this with a shared store (e.g. Upstash Redis).
 */

export interface RateLimitRule {
  perMinute: number;
  perDay: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the next request would be allowed (0 when allowed). */
  retryAfterSeconds: number;
  /** Which window blocked the request. */
  window?: "minute" | "day";
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_TRACKED_KEYS = 10_000;

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly rule: RateLimitRule,
    private readonly now: () => number = Date.now,
  ) {}

  /** Record a request for `key` if it is within limits. Rejected requests are not counted. */
  check(key: string): RateLimitResult {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((ts) => t - ts < DAY_MS);
    const lastMinute = recent.filter((ts) => t - ts < MINUTE_MS);

    if (recent.length >= this.rule.perDay) {
      return { allowed: false, window: "day", retryAfterSeconds: Math.ceil((recent[0] + DAY_MS - t) / 1000) };
    }
    if (lastMinute.length >= this.rule.perMinute) {
      return { allowed: false, window: "minute", retryAfterSeconds: Math.ceil((lastMinute[0] + MINUTE_MS - t) / 1000) };
    }

    recent.push(t);
    this.hits.delete(key); // re-insert so Map order tracks recency
    this.hits.set(key, recent);
    if (this.hits.size > MAX_TRACKED_KEYS) {
      const oldest = this.hits.keys().next().value;
      if (oldest !== undefined) this.hits.delete(oldest);
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

/** Client IP from proxy headers (Vercel sets x-forwarded-for), or "local" in development. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

/** Generation: one run = one request. Generous for people, tight for scripts. */
export const generationLimiter = new RateLimiter({ perMinute: 5, perDay: 30 });
/** Global cap on generation runs across all visitors, to prevent billing spikes. */
export const GLOBAL_DAILY_RUNS = 150;
export const globalGenerationLimiter = new RateLimiter({ perMinute: Number.POSITIVE_INFINITY, perDay: GLOBAL_DAILY_RUNS });
/**
 * Images and search: each run makes 3 of each, so these allow every permitted
 * run (30/day × 3 = 90) with headroom, but stop direct bulk use of the endpoints.
 */
export const enrichmentLimiter = new RateLimiter({ perMinute: 20, perDay: 120 });
/** App-wide daily caps for the enrichment routes: 150 runs × 3 cards. */
export const GLOBAL_DAILY_IMAGES = 450;
export const GLOBAL_DAILY_SEARCHES = 450;
export const globalImageLimiter = new RateLimiter({ perMinute: Number.POSITIVE_INFINITY, perDay: GLOBAL_DAILY_IMAGES });
export const globalSearchLimiter = new RateLimiter({ perMinute: Number.POSITIVE_INFINITY, perDay: GLOBAL_DAILY_SEARCHES });

/** A polite 429 response, or null when the request may proceed. */
export function rateLimitResponse(limiter: RateLimiter, request: Request, scope: string): Response | null {
  const result = limiter.check(`${scope}:${clientIp(request)}`);
  if (result.allowed) return null;
  const message =
    result.window === "day"
      ? "You've reached today's limit for Paradox Maker. Thanks for exploring! Please come back tomorrow."
      : `You're going a little fast. Please wait about ${result.retryAfterSeconds} seconds and try again.`;
  return Response.json(
    { error: message },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
  );
}

/** A 429 once the app-wide daily cap is reached, or null when there is capacity left. */
export function globalCapResponse(
  limiter: RateLimiter = globalGenerationLimiter,
  message = "Paradox Maker has reached its daily capacity. Thanks for your interest! Please try again tomorrow.",
): Response | null {
  const result = limiter.check("global");
  if (result.allowed) return null;
  return Response.json(
    { error: message },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
  );
}
