/** One paradox combination returned by /api/paradox. */
export interface ParadoxCombination {
  id: string;
  /** Combined paradox title, e.g. "Computing Philosophy". */
  title: string;
  /** The domain from the curated pool paired with #Blank. */
  partnerDomain: string;
  /** 2–3 sentences on why the collision is unexpected yet fertile. */
  rationale: string;
  /** Always true: every card gets a visual. */
  hasVisualMetaphor: boolean;
  needsBackground: boolean;
  /** Concrete visual metaphor for the image generator. */
  imagePrompt: string;
  /** Rank-based similarity percentile of the partner vs the idea (0–100, higher = closer). */
  similarityPercentile: number;
  /** Google Search verification, done server-side before the card is selected. */
  verification: VerifyResponse;
}

export interface ParadoxRequest {
  blank: string;
  creativity: number;
}

export interface ParadoxResponse {
  blank: string;
  creativity: number;
  tier: CreativityTier;
  combinations: ParadoxCombination[];
  /** True when at least 2 of the returned cards are "No Direct Match". */
  noveltyTargetMet: boolean;
  /** How many candidates were generated and search-verified before selection. */
  candidatesChecked: number;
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
