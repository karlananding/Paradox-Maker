import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CARD_TOKEN_TTL_MS,
  type CardPayload,
  MissingRunTokenSecretError,
  TokenUseTracker,
  requireCard,
  signCard,
  verifyCard,
} from "./run-token";

const card: CardPayload = {
  imagePrompt: "A marble bust wearing a pocket watch",
  title: "The Stoic Horology Paradox",
  partnerDomain: "Horology",
  blank: "Stoicism",
  rationale: "The more precisely we measure time, the less we feel we have.",
  needsBackground: false,
};

describe("signed card tokens", () => {
  const original = process.env.RUN_TOKEN_SECRET;
  beforeEach(() => {
    process.env.RUN_TOKEN_SECRET = "test-secret-0123456789abcdef";
  });
  afterEach(() => {
    process.env.RUN_TOKEN_SECRET = original;
  });

  it("round-trips the signed payload", () => {
    expect(verifyCard(signCard(card))).toEqual(card);
  });

  it("rejects tampered payloads, forged signatures, and malformed tokens", () => {
    const token = signCard(card);
    const [body, sig] = token.split(".");
    const forgedBody = Buffer.from(
      JSON.stringify({ ...card, imagePrompt: "anything I want", exp: Date.now() + 60_000 }),
    ).toString("base64url");
    expect(verifyCard(`${forgedBody}.${sig}`)).toBeNull();
    expect(verifyCard(`${body}.${sig.slice(0, -2)}xx`)).toBeNull();
    expect(verifyCard(`${body}`)).toBeNull();
    expect(verifyCard(`${token}.extra`)).toBeNull();
    expect(verifyCard("not-a-token")).toBeNull();
    expect(verifyCard(undefined)).toBeNull();
    expect(verifyCard(12345)).toBeNull();
  });

  it("rejects tokens signed with a different secret", () => {
    const token = signCard(card);
    process.env.RUN_TOKEN_SECRET = "another-secret";
    expect(verifyCard(token)).toBeNull();
  });

  it("expires after 10 minutes", () => {
    const now = 1_000_000;
    const token = signCard(card, now);
    expect(verifyCard(token, now + CARD_TOKEN_TTL_MS - 1)).toEqual(card);
    expect(verifyCard(token, now + CARD_TOKEN_TTL_MS)).toBeNull();
    expect(CARD_TOKEN_TTL_MS).toBe(10 * 60_000);
  });

  it("throws a clear error when the secret is missing", () => {
    delete process.env.RUN_TOKEN_SECRET;
    expect(() => signCard(card)).toThrow(MissingRunTokenSecretError);
  });

  it("allows each token twice per route (attempt + retry), then refuses", async () => {
    const tracker = new TokenUseTracker(2);
    const token = signCard(card);
    expect(requireCard(token, tracker)).toEqual(card);
    expect(requireCard(token, tracker)).toEqual(card);
    const third = requireCard(token, tracker) as Response;
    expect(third.status).toBe(429);
    // A different card has its own budget.
    expect(requireCard(signCard({ ...card, title: "Other" }), tracker)).not.toBeInstanceOf(Response);
  });

  it("answers 403 for an invalid or expired token", async () => {
    const res = requireCard("bogus.token", new TokenUseTracker()) as Response;
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(/expired/i);
  });
});
