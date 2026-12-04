import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed card tokens. /api/paradox signs the exact fields each card may use, and
 * /api/generate-image and /api/verify-search accept only a valid token and use the
 * signed fields, never raw client text. This stops those routes from being used
 * directly as a general image generator or search proxy.
 */

export const CARD_TOKEN_TTL_MS = 10 * 60_000;
/** Uses per token per route: one attempt plus one retry. */
export const MAX_USES_PER_TOKEN = 2;

export interface CardPayload {
  imagePrompt: string;
  title: string;
  partnerDomain: string;
  /** The user's idea, used by the search check. */
  blank: string;
  /** Paradox statement + explanation, used by the search check. */
  rationale: string;
  needsBackground: boolean;
}

export class MissingRunTokenSecretError extends Error {
  constructor() {
    super("RUN_TOKEN_SECRET is not set. Add it to .env.local (and to your hosting environment variables).");
    this.name = "MissingRunTokenSecretError";
  }
}

function secret(): string {
  const s = process.env.RUN_TOKEN_SECRET;
  if (!s) throw new MissingRunTokenSecretError();
  return s;
}

/** Throws MissingRunTokenSecretError early, before any paid model call. */
export function assertRunTokenSecret(): void {
  secret();
}

const hmac = (body: string) => createHmac("sha256", secret()).update(body).digest();

/** Sign a card's payload, valid for 10 minutes. */
export function signCard(payload: CardPayload, now: number = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: now + CARD_TOKEN_TTL_MS })).toString("base64url");
  return `${body}.${hmac(body).toString("base64url")}`;
}

/** The signed payload, or null if the token is malformed, tampered with, or expired. */
export function verifyCard(token: unknown, now: number = Date.now()): CardPayload | null {
  if (typeof token !== "string" || token.length > 8000) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const given = Buffer.from(sig, "base64url");
  const expected = hmac(body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as CardPayload & { exp?: number };
    if (typeof data.exp !== "number" || data.exp <= now) return null;
    const { exp: _exp, ...payload } = data;
    void _exp;
    return payload;
  } catch {
    return null;
  }
}

/** Counts how often each token was used on a route (in memory; entries expire with the token). */
export class TokenUseTracker {
  private readonly uses = new Map<string, { count: number; expires: number }>();

  constructor(
    private readonly maxUses: number = MAX_USES_PER_TOKEN,
    private readonly now: () => number = Date.now,
  ) {}

  /** Record one use; false once the token has been used `maxUses` times. */
  use(token: string): boolean {
    const t = this.now();
    for (const [key, entry] of this.uses) if (entry.expires <= t) this.uses.delete(key);
    const key = token.slice(token.lastIndexOf(".") + 1); // the signature identifies the token
    const entry = this.uses.get(key) ?? { count: 0, expires: t + CARD_TOKEN_TTL_MS };
    if (entry.count >= this.maxUses) return false;
    entry.count++;
    this.uses.set(key, entry);
    return true;
  }
}

export const imageTokenUses = new TokenUseTracker();
export const searchTokenUses = new TokenUseTracker();

/** Reject requests without a valid, unspent card token. Returns the payload or a 4xx response. */
export function requireCard(token: unknown, tracker: TokenUseTracker): CardPayload | Response {
  const payload = verifyCard(token);
  if (!payload) {
    return Response.json(
      { error: "This result has expired. Run Paradox Maker again to refresh it." },
      { status: 403 },
    );
  }
  if (!tracker.use(token as string)) {
    return Response.json({ error: "This card has already been processed. Run again for new results." }, { status: 429 });
  }
  return payload;
}
