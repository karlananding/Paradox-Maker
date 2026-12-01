import { describe, expect, it } from "vitest";
import { COPY_ATTRIBUTION, formatParadoxForClipboard } from "./format-copy";
import type { Paradox } from "./types";

const base: Paradox = {
  id: "0-horology",
  title: "The Stoic Horology Paradox",
  paradox_statement: "The more precisely we measure time, the less of it we feel we have.",
  explanation: "Stoics accept time; horology obsesses over it. Together they suggest calmer timekeeping tools.",
  match_status: "No Direct Match",
  matched_reference: null,
  match_reasoning: null,
  partnerDomain: "Horology",
  needsBackground: false,
  imagePrompt: "A marble bust wearing a pocket watch",
  similarityPercentile: 72,
};

describe("formatParadoxForClipboard", () => {
  it("includes title, pairing, statement, rationale, status, sources and attribution", () => {
    const text = formatParadoxForClipboard("Stoicism", base, {
      state: "done",
      value: {
        status: "novel",
        summary: "No direct match found.",
        sources: [{ title: "Clock design study", url: "https://example.org/clocks" }],
      },
    });
    expect(text.split("\n")[0]).toBe("The Stoic Horology Paradox");
    expect(text).toContain("Stoicism + Horology");
    expect(text).toContain(`"${base.paradox_statement}"`);
    expect(text).toContain(`Innovation Rationale:\n${base.explanation}`);
    expect(text).toContain("Match Status: No Direct Match • Original Synthesis");
    expect(text).toContain("Search Verification: No direct match found.");
    expect(text).toContain("- Clock design study — https://example.org/clocks");
    expect(text.trim().endsWith(COPY_ATTRIBUTION)).toBe(true);
    expect(COPY_ATTRIBUTION).toBe("Generated via Paradox Maker — https://paradoxmaker.gunukim.com");
  });

  it("names the matched reference and reasoning for a matched card", () => {
    const text = formatParadoxForClipboard(
      "Stoicism",
      {
        ...base,
        match_status: "Similar Match",
        matched_reference: "The Hedonic Treadmill",
        match_reasoning: "Gains in comfort reset expectations.",
      },
      { state: "done", value: { status: "similar", summary: "Related work exists.", sources: [] } },
    );
    expect(text).toContain("Match Status: Similar Match — The Hedonic Treadmill");
    expect(text).toContain("Gains in comfort reset expectations.");
    expect(text).toContain("Sources: none found");
  });

  it("says when search is still running or unavailable", () => {
    expect(formatParadoxForClipboard("Stoicism", base, { state: "loading" })).toContain(
      "Search Verification: still running",
    );
    expect(formatParadoxForClipboard("Stoicism", base, { state: "error" })).toContain(
      "Search Verification: unavailable",
    );
    expect(
      formatParadoxForClipboard("Stoicism", base, {
        state: "done",
        value: { status: "unavailable", summary: "x", sources: [] },
      }),
    ).toContain("Search Verification: unavailable");
  });
});
