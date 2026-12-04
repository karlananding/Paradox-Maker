export type MatchStatus = "No Direct Match" | "Direct Match" | "Similar Match";

/** One paradox returned by /api/paradox. Field names follow the public output contract. */
export interface Paradox {
  id: string;
  /** Paradox name, fusing the idea with the partner domain. */
  title: string;
  /** The paradox itself, in one sentence. */
  paradox_statement: string;
  /** 2–3 sentences on why the collision is unexpected yet fertile. */
  explanation: string;
  match_status: MatchStatus;
  /** Name of the established paradox/law/principle; null for "No Direct Match". */
  matched_reference: string | null;
  /** 1–2 sentences on the connection; null for "No Direct Match". */
  match_reasoning: string | null;
  /** The domain from the curated pool paired with the idea. */
  partnerDomain: string;
  needsBackground: boolean;
  /** Concrete visual metaphor for the image generator. */
  imagePrompt: string;
  /** Rank-based similarity percentile of the partner vs the idea (0–100, higher = closer). */
  similarityPercentile: number;
  /** Signed card token; required by /api/generate-image and /api/verify-search. Set by /api/paradox. */
  token?: string;
}

export interface ParadoxRequest {
  blank: string;
  creativity: number;
}

export interface ParadoxResponse {
  blank: string;
  creativity: number;
  tier: CreativityTier;
  /** Exactly 3: two "No Direct Match" and one "Direct Match" or "Similar Match", in shuffled order. */
  paradoxes: Paradox[];
}

export interface CreativityTier {
  label: string;
  /** Percent of the closest domains that are excluded. */
  excludeTopPercent: number;
  /** Sampling band in similarity percentiles, [min, max). */
  band: { min: number; max: number };
}

export interface VerifySource {
  title: string;
  url: string;
}

export type VerifyStatus = "novel" | "similar" | "unavailable";

export interface VerifyResponse {
  status: VerifyStatus;
  summary: string;
  sources: VerifySource[];
}

export interface ImageResponse {
  /** data: URL of the generated image. */
  image: string;
  model: string;
}
