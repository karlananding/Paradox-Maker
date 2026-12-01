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
import { type VerifyInput, verifyCombination } from "./search-verifier";
import type { CreativityTier, ParadoxCombination, VerifyResponse } from "./types";

export { HARD_FLOOR_PERCENTILE, clampCreativity, creativityToTier };

/* ------------------------------------------------------------------ */
/* Pure math & selection (unit-tested)                                 */
/* ------------------------------------------------------------------ */

/** Candidates generated and search-verified per run. */
export const CANDIDATE_COUNT = 7;
/** Cards returned to the UI. */
export const FINAL_COUNT = 3;
/** Minimum "No Direct Match" cards among the final ones, when enough candidates qualify. */
export const MIN_NOVEL = 2;
/** Per-candidate search verification budget, so the route stays under 60 s. */
const VERIFY_TIMEOUT_MS = 20_000;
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
  needsBackground: boolean;
  imagePrompt: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Validate model output: exactly `expectedCount` combinations, distinct titles and
 * partners, partners drawn from the sampled list (never the idea itself), non-empty
 * text, and an image prompt on every combination. Returns problems; empty = valid.
 */
export function validateCombinations(
  combos: readonly RawCombination[] | unknown,
  blank: string,
  allowedPartners: readonly string[],
  expectedCount: number = CANDIDATE_COUNT,
): string[] {
  const problems: string[] = [];
  if (!Array.isArray(combos)) return ["combinations is not an array"];
  if (combos.length !== expectedCount) {
    problems.push(`expected ${expectedCount} combinations, got ${combos.length}`);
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
    if (p === norm(blank)) problems.push(`${where}: partner equals the idea itself`);
    if (!allowed.has(p)) problems.push(`${where}: partner "${c.partnerDomain}" not in sampled domains`);
    if (partners.has(p)) problems.push(`${where}: duplicate partner "${c.partnerDomain}"`);
    partners.add(p);
    if (typeof c.title === "string") {
      const t = norm(c.title);
      if (titles.has(t)) problems.push(`${where}: duplicate title "${c.title}"`);
      titles.add(t);
    }
    if (typeof c.needsBackground !== "boolean") problems.push(`${where}: needsBackground not boolean`);
    if (typeof c.imagePrompt !== "string" || !c.imagePrompt.trim()) problems.push(`${where}: missing imagePrompt`);
  });
  return problems;
}

/**
 * Pick the final cards from search-verified candidates so that at least
 * `minNovel` are "novel" (No Direct Match) whenever enough exist.
 *
 * Preference: novel, then unverified (search unavailable), then similar, with at
 * most `finalCount - minNovel` similar cards. Only if that still leaves empty
 * slots are more similar cards used, and `noveltyTargetMet` reports false.
 * Selected cards keep their original (model-ranked) order.
 */
export function selectFinalCombinations<T extends { verification: Pick<VerifyResponse, "status"> }>(
  candidates: readonly T[],
  finalCount: number = FINAL_COUNT,
  minNovel: number = MIN_NOVEL,
): { selected: T[]; noveltyTargetMet: boolean } {
  const indexed = candidates.map((c, i) => ({ c, i }));
  const novel = indexed.filter((x) => x.c.verification.status === "novel");
  const unknown = indexed.filter((x) => x.c.verification.status === "unavailable");
  const similar = indexed.filter((x) => x.c.verification.status === "similar");
  const maxSimilar = Math.max(0, finalCount - minNovel);

  const picked: { c: T; i: number }[] = novel.slice(0, finalCount);
  for (const x of unknown) if (picked.length < finalCount) picked.push(x);
  let similarUsed = 0;
  for (const x of similar) {
    if (picked.length >= finalCount) break;
    if (similarUsed < maxSimilar) {
      picked.push(x);
      similarUsed++;
    }
  }
  // Not enough novel or unverified candidates: fill the rest rather than return fewer cards.
  for (const x of similar) if (picked.length < finalCount && !picked.includes(x)) picked.push(x);

  const novelCount = picked.filter((x) => x.c.verification.status === "novel").length;
  return {
    selected: picked.sort((a, b) => a.i - b.i).map((x) => x.c),
    noveltyTargetMet: novelCount >= Math.min(minNovel, finalCount),
  };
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
      minItems: CANDIDATE_COUNT,
      maxItems: CANDIDATE_COUNT,
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Combined paradox title: the idea fused with the partner domain, e.g. 'Computing Philosophy'.",
          },
          partnerDomain: {
            type: "string",
            description: "Exactly one domain name copied verbatim from the candidate list.",
          },
          rationale: {
            type: "string",
            description: "2–3 sentences: why the collision is unexpected yet has breakthrough potential.",
          },
          needsBackground: {
            type: "boolean",
            description: "True only if the visual metaphor cannot be understood without a scene or environment.",
          },
          imagePrompt: {
            type: "string",
            description:
              "Concrete visual metaphor that fuses a physical or symbolic object for the idea with one for the partner domain.",
          },
        },
        required: ["title", "partnerDomain", "rationale", "needsBackground", "imagePrompt"],
      },
    },
  },
  required: ["combinations"],
} as const;

const SYSTEM_INSTRUCTION = `You are an innovation strategist who engineers productive paradoxes.
Given the user's idea (a technology, theory, industry, law, formula, or similar) and a list of candidate domains, propose the ${CANDIDATE_COUNT} most provocative yet innovation-fertile pairings, ordered best first.
Rules:
- Each pairing uses the idea plus exactly ONE candidate domain, copied verbatim into partnerDomain. Use each candidate at most once.
- Favor truly unbuilt, non-obvious interdisciplinary collisions. Avoid pairings that are already established fields, well-known products, or famous research areas (for example "Computational Biology" or "Behavioral Finance") whenever a less explored pairing exists. Each pairing will be checked against Google Search, and ones with no direct existing match are preferred.
- The title fuses both fields as nouns or noun phrases (e.g. "Computing Philosophy", "Mycology Logistics"). Never use generic everyday adjectives or casual household words.
- The rationale is 2–3 sentences: why the pairing looks absurd at first, and the concrete breakthrough it could unlock (in the spirit of "Mobile Phone + Video").
- Every pairing MUST have a concrete visual metaphor in imagePrompt that combines a physical or symbolic object representing the idea with one representing the partner domain. Example for Computing + Philosophy: "An android with a retro CRT computer monitor head sitting in the pose of Rodin's The Thinker". Describe the subject only, as a minimalist editorial illustration. No text, letters, or logos in the image.
- Set needsBackground true only when the metaphor needs an environment to read; otherwise false.`;

export interface GenerateOptions {
  rng?: () => number;
}

export interface GenerateResult {
  tier: CreativityTier;
  combinations: ParadoxCombination[];
  noveltyTargetMet: boolean;
  candidatesChecked: number;
}

/** Resolve to the verification result, or "unavailable" if it errors or runs past the budget. */
async function verifyWithTimeout(input: VerifyInput): Promise<VerifyResponse> {
  const unavailable: VerifyResponse = {
    status: "unavailable",
    summary: "Search verification timed out.",
    sources: [],
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      verifyCombination(input),
      new Promise<VerifyResponse>((resolve) => {
        timer = setTimeout(() => resolve(unavailable), VERIFY_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return { ...unavailable, summary: "Search verification is unavailable right now." };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Full pipeline: embed the idea, rank the pool, sample the band, ask Gemini for 7
 * candidates, search-verify all 7 concurrently, then keep 3 with at least 2
 * "No Direct Match" when the search results allow it.
 */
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
  if (sample.length < CANDIDATE_COUNT) {
    throw new Error(`Only ${sample.length} candidate domains available; need ${CANDIDATE_COUNT}.`);
  }
  const byName = new Map(sample.map((d) => [norm(d.name), d]));
  const allowedNames = sample.map((d) => d.name);

  let raw: RawCombination[] = [];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    raw = await requestCombinations(blank, allowedNames, problems);
    problems = validateCombinations(raw, blank, allowedNames);
    if (problems.length === 0) break;
  }
  if (problems.length > 0) throw new Error(`Model output failed validation: ${problems.join("; ")}`);

  const candidatesList = await Promise.all(
    raw.map(async (c, i): Promise<ParadoxCombination> => {
      const partner = byName.get(norm(c.partnerDomain))!;
      const title = c.title.trim();
      const rationale = c.rationale.trim();
      return {
        id: `${i}-${partner.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        title,
        partnerDomain: partner.name,
        rationale,
        hasVisualMetaphor: true,
        needsBackground: c.needsBackground,
        imagePrompt: c.imagePrompt.trim(),
        similarityPercentile: Math.round(partner.percentile * 10) / 10,
        verification: await verifyWithTimeout({ title, blank, partnerDomain: partner.name, rationale }),
      };
    }),
  );

  const { selected, noveltyTargetMet } = selectFinalCombinations(candidatesList);
  return { tier, combinations: selected, noveltyTargetMet, candidatesChecked: candidatesList.length };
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
    contents: `Idea: ${blank}\n\nCandidate domains:\n${candidates.map((c) => `- ${c}`).join("\n")}${fix}`,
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
