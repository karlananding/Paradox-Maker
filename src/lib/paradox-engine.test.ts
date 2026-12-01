import { describe, expect, it } from "vitest";
import { DOMAIN_POOL } from "./domain-pool";
import {
  CANDIDATE_COUNT,
  FINAL_COUNT,
  HARD_FLOOR_PERCENTILE,
  MIN_NOVEL,
  type RawCombination,
  cosineSimilarity,
  creativityToTier,
  pickSampleSize,
  rankBySimilarity,
  sampleWithoutReplacement,
  selectBand,
  selectFinalCombinations,
  validateCombinations,
} from "./paradox-engine";
import { buildImagePrompt, ISOLATED_SUBJECT_CLAUSE, isTransientImageError } from "./image-generator";
import type { VerifyStatus } from "./types";
import { EMBEDDING_DIMENSIONS, decodeVector, encodeVector, isCompatible } from "./embedding-codec";
import storedEmbeddings from "@/data/domain-embeddings.json";
import { extractSources, fallbackVerdict } from "./search-verifier";

/** Deterministic PRNG (mulberry32) so sampling tests are reproducible. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 200 synthetic 2-D unit vectors at angles 0..199 * 0.9°, so similarity to the
 * query [1, 0] strictly decreases with the index: "d0" is closest, "d199" farthest.
 */
const N = 200;
const candidates = Array.from({ length: N }, (_, i) => {
  const angle = (i * 0.9 * Math.PI) / 180;
  return { name: `d${i}`, vector: [Math.cos(angle), Math.sin(angle)] };
});
const query = [1, 0];
const ranked = rankBySimilarity(query, candidates);
const indexOf = (name: string) => Number(name.slice(1));

describe("cosineSimilarity", () => {
  it("is 1 for identical direction, 0 for orthogonal, -1 for opposite", () => {
    expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    expect(cosineSimilarity([1, 0], [0, 5])).toBeCloseTo(0, 12);
    expect(cosineSimilarity([1, 1], [-1, -1])).toBeCloseTo(-1, 12);
  });

  it("matches a hand-computed value", () => {
    // dot = 4 + 10 + 18 = 32; |a| = sqrt(14); |b| = sqrt(77)
    expect(cosineSimilarity([1, 2, 3], [4, 5, 6])).toBeCloseTo(32 / Math.sqrt(14 * 77), 12);
  });

  it("returns 0 for a zero vector and rejects mismatched lengths", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(() => cosineSimilarity([1], [1, 2])).toThrow(/mismatch/);
  });
});

describe("rankBySimilarity", () => {
  it("sorts by similarity descending and assigns percentiles in [0, 100)", () => {
    expect(ranked.map((r) => r.name)).toEqual(candidates.map((c) => c.name));
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i].similarity).toBeLessThanOrEqual(ranked[i - 1].similarity);
      expect(ranked[i].percentile).toBeLessThan(ranked[i - 1].percentile);
    }
    expect(ranked[0].percentile).toBeLessThan(100);
    expect(ranked.at(-1)!.percentile).toBe(0);
  });

  it("puts exactly the closest 10% at percentile >= 90", () => {
    const top = ranked.filter((r) => r.percentile >= HARD_FLOOR_PERCENTILE);
    expect(top).toHaveLength(N / 10);
    expect(top.map((r) => r.name)).toEqual(candidates.slice(0, N / 10).map((c) => c.name));
  });
});

describe("creativity = 0 exclusion", () => {
  const tier = creativityToTier(0);

  it("excludes the top 10% and samples the 65–90 band", () => {
    expect(tier.excludeTopPercent).toBe(10);
    expect(tier.band).toEqual({ min: 65, max: 90 });
    expect(tier.label).toBe("Paradoxical");
  });

  it("never selects any of the 10% closest domains", () => {
    const band = selectBand(ranked, tier);
    const closest = new Set(candidates.slice(0, N / 10).map((c) => c.name));
    expect(band.length).toBeGreaterThanOrEqual(15);
    for (const d of band) {
      expect(closest.has(d.name)).toBe(false);
      expect(d.percentile).toBeLessThan(90);
      expect(d.percentile).toBeGreaterThanOrEqual(65);
    }
  });

  it("keeps the hard floor across many random samples", () => {
    const rng = seeded(42);
    const band = selectBand(ranked, tier);
    for (let i = 0; i < 200; i++) {
      for (const d of sampleWithoutReplacement(band, pickSampleSize(rng), rng)) {
        expect(indexOf(d.name)).toBeGreaterThanOrEqual(N / 10);
      }
    }
  });
});

describe("creativity slider monotonicity", () => {
  const steps = Array.from({ length: 101 }, (_, c) => c);

  it("matches the spec anchors at 0, 50 and 100", () => {
    expect(creativityToTier(50)).toMatchObject({ excludeTopPercent: 40, band: { min: 30, max: 60 } });
    expect(creativityToTier(100)).toMatchObject({ excludeTopPercent: 70, band: { min: 0, max: 30 } });
    expect(creativityToTier(50).label).toBe("Radical");
    expect(creativityToTier(100).label).toBe("Extreme Collision");
  });

  it("never increases the band edges or decreases the exclusion as creativity rises", () => {
    for (let c = 1; c <= 100; c++) {
      const prev = creativityToTier(c - 1);
      const cur = creativityToTier(c);
      expect(cur.band.max).toBeLessThanOrEqual(prev.band.max);
      expect(cur.band.min).toBeLessThanOrEqual(prev.band.min);
      expect(cur.excludeTopPercent).toBeGreaterThanOrEqual(prev.excludeTopPercent);
      expect(cur.band.max).toBeLessThanOrEqual(HARD_FLOOR_PERCENTILE);
    }
  });

  it("shifts the selected band toward lower similarity", () => {
    const meanSimilarity = (c: number) => {
      const band = selectBand(ranked, creativityToTier(c));
      return band.reduce((s, d) => s + d.similarity, 0) / band.length;
    };
    const means = steps.filter((c) => c % 10 === 0).map(meanSimilarity);
    for (let i = 1; i < means.length; i++) expect(means[i]).toBeLessThan(means[i - 1]);
    // At 100, every selected domain is in the bottom 30%.
    for (const d of selectBand(ranked, creativityToTier(100))) expect(indexOf(d.name)).toBeGreaterThanOrEqual(140);
  });

  it("clamps out-of-range and non-numeric creativity", () => {
    expect(creativityToTier(-20)).toEqual(creativityToTier(0));
    expect(creativityToTier(250)).toEqual(creativityToTier(100));
    expect(creativityToTier(Number.NaN)).toEqual(creativityToTier(0));
  });
});

describe("selectBand on a small pool", () => {
  it("widens to reach the minimum size without crossing the hard floor", () => {
    const small = rankBySimilarity(query, candidates.slice(0, 30));
    const band = selectBand(small, creativityToTier(0), 15);
    expect(band.length).toBeGreaterThanOrEqual(15);
    for (const d of band) expect(d.percentile).toBeLessThan(HARD_FLOOR_PERCENTILE);
  });
});

describe("sampling", () => {
  it("draws 15–20 distinct items", () => {
    const rng = seeded(7);
    for (let i = 0; i < 100; i++) {
      const size = pickSampleSize(rng);
      expect(size).toBeGreaterThanOrEqual(15);
      expect(size).toBeLessThanOrEqual(20);
      const sample = sampleWithoutReplacement(ranked, size, rng);
      expect(new Set(sample.map((d) => d.name)).size).toBe(size);
    }
  });
});

describe("validateCombinations", () => {
  const allowed = [
    "Mycology",
    "Stoic Philosophy",
    "Aquaculture",
    "Acoustics",
    "Tokenomics",
    "Horology",
    "Puppetry",
    "Glaciology",
  ];
  const make = (partner: string, i: number): RawCombination => ({
    title: `Computing ${partner}`,
    partnerDomain: partner,
    rationale: `Reason ${i}. It matters.`,
    needsBackground: false,
    imagePrompt: `A visual for ${partner}`,
  });
  const valid = allowed.slice(0, CANDIDATE_COUNT).map(make);
  const last = CANDIDATE_COUNT - 1;

  it(`accepts ${CANDIDATE_COUNT} distinct, well-formed candidates`, () => {
    expect(CANDIDATE_COUNT).toBeGreaterThanOrEqual(6);
    expect(CANDIDATE_COUNT).toBeLessThanOrEqual(7);
    expect(validateCombinations(valid, "Computing", allowed)).toEqual([]);
  });

  it("rejects the wrong count", () => {
    expect(validateCombinations(valid.slice(0, last), "Computing", allowed)).toContain(
      `expected ${CANDIDATE_COUNT} combinations, got ${last}`,
    );
    expect(validateCombinations([...valid, make("Glaciology", 8)], "Computing", allowed)[0]).toMatch(
      new RegExp(`got ${CANDIDATE_COUNT + 1}`),
    );
  });

  it("rejects duplicate partners and duplicate titles", () => {
    const dupPartner = [...valid.slice(0, last), { ...valid[last - 1], title: "Another title" }];
    expect(validateCombinations(dupPartner, "Computing", allowed).join()).toMatch(/duplicate partner/);
    const dupTitle = [...valid.slice(0, last), { ...valid[last], title: valid[0].title.toUpperCase() }];
    expect(validateCombinations(dupTitle, "Computing", allowed).join()).toMatch(/duplicate title/);
  });

  it("rejects partners outside the sample, the idea itself, and missing image prompts", () => {
    const outside = [...valid.slice(0, last), make("Chair", 9)];
    expect(validateCombinations(outside, "Computing", allowed).join()).toMatch(/not in sampled domains/);
    const self = [...valid.slice(0, last), make("Computing", 9)];
    expect(validateCombinations(self, "Computing", [...allowed, "Computing"]).join()).toMatch(/equals the idea/);
    const noPrompt = [...valid.slice(0, last), { ...valid[last], imagePrompt: " " }];
    expect(validateCombinations(noPrompt, "Computing", allowed).join()).toMatch(/missing imagePrompt/);
  });

  it("rejects non-array input", () => {
    expect(validateCombinations(null, "Computing", allowed)).toEqual(["combinations is not an array"]);
  });
});

describe("selectFinalCombinations (3 cards, at least 2 No Direct Match)", () => {
  type S = VerifyStatus;
  const cands = (...statuses: S[]) => statuses.map((status, i) => ({ id: `c${i}`, verification: { status } }));
  const ids = (r: { selected: { id: string }[] }) => r.selected.map((c) => c.id);
  const statusesOf = (r: { selected: { verification: { status: S } }[] }) => r.selected.map((c) => c.verification.status);

  it("returns exactly 3 cards with at least 2 novel whenever 2+ novel candidates exist", () => {
    expect(FINAL_COUNT).toBe(3);
    expect(MIN_NOVEL).toBe(2);
    const all: S[] = ["novel", "similar", "unavailable"];
    // Every 7-candidate status combination (3^7 = 2187).
    for (let n = 0; n < 3 ** CANDIDATE_COUNT; n++) {
      const statuses = Array.from({ length: CANDIDATE_COUNT }, (_, k) => all[Math.floor(n / 3 ** k) % 3]);
      const result = selectFinalCombinations(cands(...statuses));
      const picked = statusesOf(result);
      const novelAvailable = statuses.filter((s) => s === "novel").length;
      expect(result.selected).toHaveLength(FINAL_COUNT);
      expect(new Set(ids(result)).size).toBe(FINAL_COUNT);
      if (novelAvailable >= MIN_NOVEL) {
        expect(picked.filter((s) => s === "novel").length).toBeGreaterThanOrEqual(MIN_NOVEL);
        expect(picked.filter((s) => s === "similar").length).toBeLessThanOrEqual(FINAL_COUNT - MIN_NOVEL);
        expect(result.noveltyTargetMet).toBe(true);
      } else {
        expect(picked.filter((s) => s === "novel").length).toBe(novelAvailable);
        expect(result.noveltyTargetMet).toBe(false);
      }
    }
  });

  it("prefers 3 novel cards over a similar one", () => {
    const r = selectFinalCombinations(cands("similar", "novel", "novel", "similar", "novel", "similar", "similar"));
    expect(statusesOf(r)).toEqual(["novel", "novel", "novel"]);
  });

  it("allows one similar card when only 2 are novel", () => {
    const r = selectFinalCombinations(cands("similar", "similar", "novel", "similar", "novel", "similar", "similar"));
    expect(ids(r)).toEqual(["c0", "c2", "c4"]);
    expect(r.noveltyTargetMet).toBe(true);
  });

  it("prefers unverified over similar cards and keeps the model's ranking order", () => {
    const r = selectFinalCombinations(cands("similar", "unavailable", "novel", "similar", "similar", "similar", "similar"));
    expect(ids(r)).toEqual(["c0", "c1", "c2"]);
    expect(r.noveltyTargetMet).toBe(false);
  });

  it("still returns 3 cards when every candidate is similar", () => {
    const r = selectFinalCombinations(cands(...Array<S>(CANDIDATE_COUNT).fill("similar")));
    expect(ids(r)).toEqual(["c0", "c1", "c2"]);
    expect(r.noveltyTargetMet).toBe(false);
  });
});

describe("domain pool", () => {
  it("has 150+ unique entries and no casual nouns", () => {
    expect(DOMAIN_POOL.length).toBeGreaterThanOrEqual(150);
    const names = DOMAIN_POOL.map((d) => d.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    for (const casual of ["apple", "chair", "running"]) expect(names).not.toContain(casual);
  });
});

describe("embedding codec", () => {
  it("round-trips vectors with pairwise cosine similarity preserved to within 2e-3", () => {
    const rng = seeded(3);
    const rand = () => Array.from({ length: EMBEDDING_DIMENSIONS }, () => rng() * 2 - 1);
    for (let i = 0; i < 20; i++) {
      const a = rand();
      const b = rand();
      const decodedA = decodeVector(encodeVector(a));
      expect(decodedA).toHaveLength(EMBEDDING_DIMENSIONS);
      expect(cosineSimilarity(a, decodedA)).toBeGreaterThan(0.9995);
      expect(Math.abs(cosineSimilarity(decodedA, decodeVector(encodeVector(b))) - cosineSimilarity(a, b))).toBeLessThan(
        2e-3,
      );
    }
  });

  it("ships precomputed embeddings for every domain in the pool", () => {
    expect(isCompatible(storedEmbeddings)).toBe(true);
    const items = storedEmbeddings.items as Record<string, string>;
    for (const d of DOMAIN_POOL) {
      expect(items[d.name], d.name).toBeTypeOf("string");
      expect(decodeVector(items[d.name])).toHaveLength(EMBEDDING_DIMENSIONS);
    }
  });
});

describe("image prompt", () => {
  it("forces an isolated white-background subject unless a background is needed", () => {
    expect(buildImagePrompt("A clock made of mushrooms", false)).toContain(ISOLATED_SUBJECT_CLAUSE);
    expect(buildImagePrompt("A clock made of mushrooms", true)).not.toContain(ISOLATED_SUBJECT_CLAUSE);
  });

  it("retries transient image errors but not quota errors", () => {
    expect(isTransientImageError({ status: 503, message: "UNAVAILABLE" })).toBe(true);
    expect(isTransientImageError({ status: 500, message: "INTERNAL" })).toBe(true);
    expect(isTransientImageError(new TypeError("fetch failed"))).toBe(true);
    expect(isTransientImageError({ status: 429, message: "RESOURCE_EXHAUSTED quota" })).toBe(false);
    expect(isTransientImageError({ status: 400, message: "INVALID_ARGUMENT" })).toBe(false);
  });
});

describe("extractSources", () => {
  it("keeps only real, unique http(s) grounding URLs", () => {
    const sources = extractSources({
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: "https://example.org/a", title: "Paper A" } },
              { web: { uri: "https://example.org/a", title: "Paper A again" } },
              { web: { uri: "javascript:alert(1)", title: "bad" } },
              { web: { uri: "https://example.com/b", domain: "example.com" } },
              { retrievedContext: { uri: "gs://bucket/x" } },
            ],
          },
        },
      ],
    });
    expect(sources).toEqual([
      { title: "Paper A", url: "https://example.org/a" },
      { title: "example.com", url: "https://example.com/b" },
    ]);
  });

  it("falls back to Step 1 wording for the verdict", () => {
    expect(fallbackVerdict("No direct match. Nearest work: haptic feedback research.")).toBe("novel");
    expect(fallbackVerdict("- Startup X sells exactly this product.")).toBe("similar");
  });

  it("returns an empty list when there is no grounding metadata", () => {
    expect(extractSources({ candidates: [] })).toEqual([]);
    expect(extractSources({})).toEqual([]);
  });
});
