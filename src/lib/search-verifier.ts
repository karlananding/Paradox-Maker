import "server-only";
import { ThinkingLevel, type GenerateContentResponse } from "@google/genai";
import { MODELS, getGemini, isOverloadedError, isRateLimitError } from "./gemini";
import type { VerifyResponse, VerifySource } from "./types";

export interface VerifyInput {
  title: string;
  blank: string;
  partnerDomain: string;
  rationale: string;
}

const MAX_SOURCES = 6;

/** Pull cited web sources out of grounding metadata. Only URLs the API returned are kept. */
export function extractSources(res: Pick<GenerateContentResponse, "candidates">): VerifySource[] {
  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: VerifySource[] = [];
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    if (!uri || !/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({ title: chunk.web?.title?.trim() || chunk.web?.domain || new URL(uri).hostname, url: uri });
    if (sources.length >= MAX_SOURCES) break;
  }
  return sources;
}

/**
 * Two-step pipeline. Search grounding and JSON output are never combined in one call.
 * Step 1: grounded plain-text search. Step 2: classify Step 1's text into a verdict
 * without tools. Sources always come from Step 1's grounding metadata, never from model text.
 */
export async function verifyCombination(input: VerifyInput): Promise<VerifyResponse> {
  const ai = getGemini();

  // Step 1: Google Search grounding, plain text.
  let step1Text = "";
  let sources: VerifySource[] = [];
  try {
    const res = await ai.models.generateContent({
      model: MODELS.reasoning,
      contents: `Search the web for existing products, startups, research papers, or theories that already combine "${input.blank}" with "${input.partnerDomain}" in the way described below.

Concept: ${input.title}
Description: ${input.rationale}

Report in plain text, at most 5 short bullet points, what already exists and how close each item is to this exact concept. If nothing directly matches, say "No direct match" and mention only the nearest related work.`,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    step1Text = res.text?.trim() ?? "";
    sources = extractSources(res);
  } catch (error) {
    console.warn("Search grounding failed:", error instanceof Error ? error.message : error);
    return {
      status: "unavailable",
      summary: isRateLimitError(error)
        ? "Search is rate-limited right now. Try again in a minute."
        : isOverloadedError(error)
          ? "The search model is busy right now. Try again in a minute."
          : "Search verification is unavailable right now.",
      sources: [],
    };
  }

  if (sources.length === 0) {
    return {
      status: "novel",
      summary: step1Text ? firstSentence(step1Text) : "Google Search returned no matching results.",
      sources: [],
    };
  }

  // Step 2: normalize the summary into UI fields, no tools.
  try {
    const res = await ai.models.generateContent({
      model: MODELS.reasoning,
      contents: `Concept: ${input.title}\n\nSearch findings:\n${step1Text}\n\nDoes any finding directly match this concept (same combination applied the same way), rather than being merely related?`,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: {
          type: "object",
          properties: {
            directMatch: { type: "boolean" },
            summary: { type: "string", description: "One sentence, at most 30 words, for a UI badge tooltip." },
          },
          required: ["directMatch", "summary"],
        },
        // gemini-4-hydrogen rejects MINIMAL (HTTP 400); LOW is its lowest supported level.
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    const parsed = JSON.parse(res.text ?? "{}") as { directMatch?: boolean; summary?: string };
    if (typeof parsed.directMatch !== "boolean") throw new Error("Step 2 returned no directMatch verdict");
    return {
      status: parsed.directMatch ? "similar" : "novel",
      summary: parsed.summary?.trim() || firstSentence(step1Text),
      sources,
    };
  } catch (error) {
    // Step 2 is optional: fall back to Step 1's own wording.
    console.warn("Search verdict step failed:", error instanceof Error ? error.message : error);
    return { status: fallbackVerdict(step1Text), summary: firstSentence(step1Text), sources };
  }
}

/** Verdict from Step 1's plain text: "novel" only if it explicitly reports no direct match. */
export function fallbackVerdict(step1Text: string): "novel" | "similar" {
  return /\bno direct (match|equivalent)\b/i.test(step1Text) ? "novel" : "similar";
}

function firstSentence(text: string): string {
  const clean = text.replace(/^[\s*\-•]+/, "").replace(/\s+/g, " ").trim();
  const match = clean.match(/^.{1,240}?[.!?](\s|$)/);
  return (match ? match[0] : clean.slice(0, 240)).trim();
}
