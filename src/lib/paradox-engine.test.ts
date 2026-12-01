import { describe, expect, it } from "vitest";
import { DOMAIN_POOL } from "./domain-pool";
import {
  HARD_FLOOR_PERCENTILE,
  MATCHED_COUNT,
  NOVEL_COUNT,
  PARADOX_COUNT,
  type RawParadox,
  cosineSimilarity,
  creativityToTier,
  pickSampleSize,
  rankBySimilarity,
  sampleWithoutReplacement,
  selectBand,
  shuffle,
  toParadox,
  validateParadoxes,
} from "./paradox-engine";
import { buildImagePrompt, ISOLATED_SUBJECT_CLAUSE, isTransientImageError } from "./image-generator";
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

describe("validateParadoxes (exactly 3: 2 No Direct Match + 1 matched)", () => {
  const allowed = ["Mycology", "Stoic Philosophy", "Aquaculture", "Acoustics", "Tokenomics"];
  const novel = (partner: string): RawParadox => ({
    title: `The ${partner} Paradox`,
    paradox_statement: `The more ${partner}, the less certainty.`,
    explanation: "It looks absurd. It could unlock something new.",
    match_status: "No Direct Match",
    matched_reference: "",
    match_reasoning: "",
    partnerDomain: partner,
    needsBackground: false,
    imagePrompt: `A visual for ${partner}`,
  });
  const similar = (partner: string): RawParadox => ({
    ...novel(partner),
    match_status: "Similar Match",
    matched_reference: "Jevons Paradox",
    match_reasoning: "Efficiency gains raise total consumption, as in Jevons Paradox.",
  });
  const valid = [novel("Mycology"), similar("Aquaculture"), novel("Acoustics")];
  const check = (items: unknown) => validateParadoxes(items, "Computing", allowed).join("; ");

  it("accepts 2 No Direct Match + 1 Similar Match or Direct Match", () => {
    expect(PARADOX_COUNT).toBe(3);
    expect(NOVEL_COUNT + MATCHED_COUNT).toBe(PARADOX_COUNT);
    expect(validateParadoxes(valid, "Computing", allowed)).toEqual([]);
    const direct = [novel("Mycology"), { ...similar("Aquaculture"), match_status: "Direct Match" }, novel("Acoustics")];
    expect(validateParadoxes(direct, "Computing", allowed)).toEqual([]);
  });

  it("rejects any count other than 3", () => {
    expect(check(valid.slice(0, 2))).toMatch(/expected 3 paradoxes, got 2/);
    expect(check([...valid, novel("Tokenomics")])).toMatch(/expected 3 paradoxes, got 4/);
  });

  it("rejects any distribution other than 2 novel + 1 matched", () => {
    expect(check([novel("Mycology"), novel("Aquaculture"), novel("Acoustics")])).toMatch(
      /expected 1 "Direct Match" or "Similar Match" item, got 0/,
    );
    expect(check([similar("Mycology"), similar("Aquaculture"), novel("Acoustics")])).toMatch(
      /expected 2 "No Direct Match" items, got 1/,
    );
    expect(check([novel("Mycology"), { ...similar("Aquaculture"), match_status: "Partial Match" }, novel("Acoustics")])).toMatch(
      /invalid match_status "Partial Match"/,
    );
  });

  it("requires reference and reasoning only on the matched item", () => {
    expect(check([novel("Mycology"), { ...similar("Aquaculture"), matched_reference: " " }, novel("Acoustics")])).toMatch(
      /needs matched_reference/,
    );
    expect(check([novel("Mycology"), { ...similar("Aquaculture"), match_reasoning: "" }, novel("Acoustics")])).toMatch(
      /needs match_reasoning/,
    );
    expect(check([{ ...novel("Mycology"), matched_reference: "Moravec's Paradox" }, similar("Aquaculture"), novel("Acoustics")])).toMatch(
      /must have empty matched_reference and match_reasoning/,
    );
  });

  it("rejects missing text, duplicates, partners outside the sample, and missing image prompts", () => {
    expect(check([{ ...novel("Mycology"), paradox_statement: "" }, similar("Aquaculture"), novel("Acoustics")])).toMatch(
      /empty paradox_statement/,
    );
    expect(check([novel("Mycology"), similar("Aquaculture"), novel("Mycology")])).toMatch(/duplicate partner/);
    expect(check([novel("Mycology"), similar("Aquaculture"), novel("Chair")])).toMatch(/not in sampled domains/);
    expect(check([novel("Mycology"), similar("Aquaculture"), { ...novel("Acoustics"), imagePrompt: "" }])).toMatch(
      /missing imagePrompt/,
    );
    expect(validateParadoxes(null, "Computing", allowed)).toEqual(["paradoxes is not an array"]);
  });

  it("maps empty reference fields to null and keeps them on the matched item", () => {
    const partner = { name: "Mycology", percentile: 72.34 };
    const n = toParadox(novel("Mycology"), 0, partner);
    expect(n.matched_reference).toBeNull();
    expect(n.match_reasoning).toBeNull();
    expect(n.similarityPercentile).toBe(72.3);
    const m = toParadox(similar("Mycology"), 1, partner);
    expect(m.match_status).toBe("Similar Match");
    expect(m.matched_reference).toBe("Jevons Paradox");
    expect(m.match_reasoning).toMatch(/Jevons/);
  });
});

describe("shuffle", () => {
  it("keeps all 3 items and moves the matched card across every position", () => {
    const items = ["novel-a", "matched", "novel-b"];
    const rng = seeded(11);
    const positions = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const out = shuffle(items, rng);
      expect([...out].sort()).toEqual([...items].sort());
      positions.add(out.indexOf("matched"));
    }
    expect(positions).toEqual(new Set([0, 1, 2]));
    expect(items).toEqual(["novel-a", "matched", "novel-b"]); // input untouched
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
