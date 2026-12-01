import { ThinkingLevel } from "@google/genai";
import { HARD_FLOOR_PERCENTILE, clampCreativity, creativityToTier } from "./creativity";
import storedEmbeddings from "@/data/domain-embeddings.json";
import { DOMAIN_NAMES } from "./domain-pool";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EMBEDDING_TASK_TYPE,
  type EmbeddingFile,
  decodeVector,
  isCompatible,
} from "./embedding-codec";
import { MODELS, getGemini } from "./gemini";
import type { CreativityTier, ParadoxCombination } from "./types";

export { HARD_FLOOR_PERCENTILE, clampCreativity, creativityToTier };

/* ------------------------------------------------------------------ */
/* Pure math & selection (unit-tested)                                 */
/* ------------------------------------------------------------------ */

export const COMBINATION_COUNT = 5;
export const MIN_SAMPLE = 15;
export const MAX_SAMPLE = 20;

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  }
  if (a.length === 0) throw new Error("Cannot compare empty vectors");
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface RankedDomain {
  name: string;
  similarity: number;
  /**
   * Rank-based percentile in [0, 100): 100 * (n - 1 - rank) / n, where rank 0 is
   * the most similar domain. The top 10% of domains therefore have percentile >= 90.
   */
  percentile: number;
}

/** Sort candidates by cosine similarity to the query (descending) and assign percentiles. */
export function rankBySimilarity(
  query: readonly number[],
  candidates: readonly { name: string; vector: readonly number[] }[],
): RankedDomain[] {
  const n = candidates.length;
  return candidates
    .map((c) => ({ name: c.name, similarity: cosineSimilarity(query, c.vector) }))
    .sort((x, y) => y.similarity - x.similarity || x.name.localeCompare(y.name))
    .map((c, rank) => ({ ...c, percentile: (100 * (n - 1 - rank)) / n }));
}

/**
 * Domains whose percentile falls inside the tier's band [min, max). The top 10%
 * (percentile >= 90) is never returned. If the band holds fewer than `minSize`
 * domains (small pools), it widens downward first, then upward, but never past
 * the hard floor.
 */
export function selectBand(
  ranked: readonly RankedDomain[],
  tier: CreativityTier,
  minSize = MIN_SAMPLE,
): RankedDomain[] {
  const allowed = ranked.filter((d) => d.percentile < HARD_FLOOR_PERCENTILE);
  let min = tier.band.min;
  let max = Math.min(tier.band.max, HARD_FLOOR_PERCENTILE);
  const pick = () => allowed.filter((d) => d.percentile >= min && d.percentile < max);
  let band = pick();
  while (band.length < Math.min(minSize, allowed.length) && (min > 0 || max < HARD_FLOOR_PERCENTILE)) {
    if (min > 0) min = Math.max(0, min - 5);
    else max = Math.min(HARD_FLOOR_PERCENTILE, max + 5);
    band = pick();
  }
  return band;
}

/** Fisher–Yates sample of `count` items without replacement. */
export function sampleWithoutReplacement<T>(items: readonly T[], count: number, rng: () => number = Math.random): T[] {
  const copy = items.slice();
  const k = Math.min(count, copy.length);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rng() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, k);
}

/** Random sample size between MIN_SAMPLE and MAX_SAMPLE (inclusive). */
export function pickSampleSize(rng: () => number = Math.random): number {
  return MIN_SAMPLE + Math.floor(rng() * (MAX_SAMPLE - MIN_SAMPLE + 1));
}

export interface RawCombination {
  title: string;
  partnerDomain: string;
  rationale: string;
  hasVisualMetaphor: boolean;
  needsBackground: boolean;
  imagePrompt: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Validate model output: exactly 5 combinations, distinct titles and partners,
 * partners drawn from the sampled list (never #Blank itself), and non-empty text.
 * Returns the list of problems; empty means valid.
 */
export function validateCombinations(
  combos: readonly RawCombination[] | unknown,
  blank: string,
  allowedPartners: readonly string[],
): string[] {
  const problems: string[] = [];
  if (!Array.isArray(combos)) return ["combinations is not an array"];
  if (combos.length !== COMBINATION_COUNT) {
    problems.push(`expected ${COMBINATION_COUNT} combinations, got ${combos.length}`);
  }
  const allowed = new Set(allowedPartners.map(norm));
  const titles = new Set<string>();
  const partners = new Set<string>();
  combos.forEach((raw, i) => {
    const c = raw as Partial<RawCombination>;
    const where = `combination ${i + 1}`;
    if (typeof c.title !== "string" || !c.title.trim()) problems.push(`${where}: empty title`);
    if (typeof c.rationale !== "string" || !c.rationale.trim()) problems.push(`${where}: empty rationale`);
    if (typeof c.partnerDomain !== "string" || !c.partnerDomain.trim()) {
      problems.push(`${where}: empty partnerDomain`);
      return;
    }
    const p = norm(c.partnerDomain);
    if (p === norm(blank)) problems.push(`${where}: partner equals #Blank`);
    if (!allowed.has(p)) problems.push(`${where}: partner "${c.partnerDomain}" not in sampled domains`);
    if (partners.has(p)) problems.push(`${where}: duplicate partner "${c.partnerDomain}"`);
    partners.add(p);
    if (typeof c.title === "string") {
      const t = norm(c.title);
      if (titles.has(t)) problems.push(`${where}: duplicate title "${c.title}"`);
      titles.add(t);
    }
    if (typeof c.hasVisualMetaphor !== "boolean") problems.push(`${where}: hasVisualMetaphor not boolean`);
    if (typeof c.needsBackground !== "boolean") problems.push(`${where}: needsBackground not boolean`);
    if (c.hasVisualMetaphor === true && (typeof c.imagePrompt !== "string" || !c.imagePrompt.trim())) {
      problems.push(`${where}: hasVisualMetaphor but no imagePrompt`);
    }
  });
  return problems;
}

/* ------------------------------------------------------------------ */
/* Embeddings (cached)                                                  */
/* ------------------------------------------------------------------ */

const EMBED_BATCH = 100;

let poolEmbeddings: Promise<{ name: string; vector: number[] }[]> | null = null;

async function embedTexts(texts: readonly string[]): Promise<number[][]> {
  const ai = getGemini();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const chunk = texts.slice(i, i + EMBED_BATCH);
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: chunk,
      config: { taskType: EMBEDDING_TASK_TYPE, outputDimensionality: EMBEDDING_DIMENSIONS },
    });
    const vectors = res.embeddings?.map((e) => e.values ?? []) ?? [];
    if (vectors.length !== chunk.length || vectors.some((v) => v.length === 0)) {
      throw new Error(`Embedding API returned ${vectors.length} vectors for ${chunk.length} inputs`);
    }
    out.push(...vectors);
  }
  return out;
}

/**
 * Domain pool embeddings, kept in memory per server instance. Vectors come from
 * src/data/domain-embeddings.json (npm run embed:domains); only pool names missing
 * from that file are embedded at runtime.
 */
function getPoolEmbeddings(): Promise<{ name: string; vector: number[] }[]> {
  poolEmbeddings ??= (async () => {
    const stored = isCompatible(storedEmbeddings) ? (storedEmbeddings as EmbeddingFile).items : {};
    const missing = DOMAIN_NAMES.filter((name) => !stored[name]);
    const fresh = missing.length ? await embedTexts(missing) : [];
    const freshByName = new Map(missing.map((name, i) => [name, fresh[i]]));
    return DOMAIN_NAMES.map((name) => ({
      name,
      vector: stored[name] ? decodeVector(stored[name]) : freshByName.get(name)!,
    }));
  })().catch((error) => {
    poolEmbeddings = null; // allow a retry on the next request
    throw error;
  });
  return poolEmbeddings;
}

/* ------------------------------------------------------------------ */
/* Generation                                                           */
/* ------------------------------------------------------------------ */

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    combinations: {
      type: "array",
      minItems: COMBINATION_COUNT,
      maxItems: COMBINATION_COUNT,
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Combined paradox title: #Blank fused with the partner domain, e.g. 'Computing Philosophy'.",
          },
          partnerDomain: {
            type: "string",
            description: "Exactly one domain name copied verbatim from the candidate list.",
          },
          rationale: {
            type: "string",
            description: "2–3 sentences: why the collision is unexpected yet has breakthrough potential.",
          },
          hasVisualMetaphor: {
            type: "boolean",
            description: "True only if a single clear, concrete visual metaphor captures the idea.",
          },
          needsBackground: {
            type: "boolean",
            description: "True only if the metaphor cannot be understood without a scene or environment.",
          },
          imagePrompt: {
            type: "string",
            description: "Concise image prompt for the visual metaphor; empty string when hasVisualMetaphor is false.",
          },
        },
        required: ["title", "partnerDomain", "rationale", "hasVisualMetaphor", "needsBackground", "imagePrompt"],
      },
    },
  },
  required: ["combinations"],
} as const;

const SYSTEM_INSTRUCTION = `You are an innovation strategist who engineers productive paradoxes.
Given a seed field (#Blank) and a list of candidate domains, choose the ${COMBINATION_COUNT} most provocative yet innovation-fertile pairings.
Rules:
- Each pairing uses #Blank plus exactly ONE candidate domain, copied verbatim into partnerDomain. Use each candidate at most once.
- The title fuses both fields as nouns or noun phrases (e.g. "Computing Philosophy", "Mycology Logistics"). Never use generic everyday adjectives or casual household words.
- The rationale is 2–3 sentences: why the pairing looks absurd at first, and the concrete breakthrough it could unlock (in the spirit of "Mobile Phone + Video").
- Set hasVisualMetaphor true only when one concrete, drawable object or scene expresses the idea. Abstract ideas get false and an empty imagePrompt.
- Set needsBackground true only when the metaphor needs an environment to read; otherwise false.
- imagePrompt describes the subject only, as a minimalist editorial illustration. No text, letters, or logos in the image.`;

export interface GenerateOptions {
  rng?: () => number;
}

export interface GenerateResult {
  tier: CreativityTier;
  combinations: ParadoxCombination[];
}

/** Full pipeline: embed #Blank, rank the pool, sample the band, ask Gemini for 5 combinations. */
export async function generateParadoxes(
  blankInput: string,
  creativityInput: number,
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  const rng = options.rng ?? Math.random;
  const blank = blankInput.trim();
  const creativity = clampCreativity(creativityInput);
  const tier = creativityToTier(creativity);

  const [pool, [blankVector]] = await Promise.all([getPoolEmbeddings(), embedTexts([blank])]);
  // Never pair #Blank with itself.
  const candidates = pool.filter((d) => norm(d.name) !== norm(blank));
  const ranked = rankBySimilarity(blankVector, candidates);
  const band = selectBand(ranked, tier);
  const sample = sampleWithoutReplacement(band, pickSampleSize(rng), rng);
  if (sample.length < COMBINATION_COUNT) {
    throw new Error(`Only ${sample.length} candidate domains available; need ${COMBINATION_COUNT}.`);
  }
  const byName = new Map(sample.map((d) => [norm(d.name), d]));
  const allowedNames = sample.map((d) => d.name);

  let lastProblems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await requestCombinations(blank, allowedNames, lastProblems);
    lastProblems = validateCombinations(raw, blank, allowedNames);
    if (lastProblems.length === 0) {
      return {
        tier,
        combinations: raw.map((c, i) => {
          const partner = byName.get(norm(c.partnerDomain))!;
          return {
            id: `${i}-${partner.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            title: c.title.trim(),
            partnerDomain: partner.name,
            rationale: c.rationale.trim(),
            hasVisualMetaphor: c.hasVisualMetaphor,
            needsBackground: c.needsBackground,
            imagePrompt: c.hasVisualMetaphor ? c.imagePrompt.trim() : "",
            similarityPercentile: Math.round(partner.percentile * 10) / 10,
          };
        }),
      };
    }
  }
  throw new Error(`Model output failed validation: ${lastProblems.join("; ")}`);
}

async function requestCombinations(
  blank: string,
  candidates: readonly string[],
  previousProblems: readonly string[],
): Promise<RawCombination[]> {
  const ai = getGemini();
  const fix = previousProblems.length
    ? `\n\nYour previous answer was rejected for: ${previousProblems.join("; ")}. Fix these issues.`
    : "";
  // No temperature/topP/topK: not supported on this model family.
  const res = await ai.models.generateContent({
    model: MODELS.reasoning,
    contents: `#Blank: ${blank}\n\nCandidate domains:\n${candidates.map((c) => `- ${c}`).join("\n")}${fix}`,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseJsonSchema: RESPONSE_SCHEMA,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  const text = res.text;
  if (!text) throw new Error("Empty response from the reasoning model");
  const parsed = JSON.parse(text) as { combinations?: RawCombination[] };
  return parsed.combinations ?? [];
}
