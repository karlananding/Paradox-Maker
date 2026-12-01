import { errorResponse, readJson } from "@/lib/api-errors";
import { MAX_IDEA_LENGTH, validateIdea } from "@/lib/input-guard";
import { clampCreativity, generateParadoxes } from "@/lib/paradox-engine";
import { generationLimiter, globalCapResponse, rateLimitResponse } from "@/lib/rate-limit";
import type { ParadoxResponse } from "@/lib/types";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  // Every request counts toward the per-IP limit (5/min, 30/day), valid or not.
  const limited = rateLimitResponse(generationLimiter, request, "paradox");
  if (limited) return limited;

  const body = await readJson(request);
  const raw = typeof body?.blank === "string" ? body.blank.trim() : "";
  if (!raw) {
    return Response.json({ error: "Enter your idea: a technology, theory, industry, etc." }, { status: 400 });
  }
  if (raw.length > MAX_IDEA_LENGTH) {
    return Response.json(
      { error: `Your idea must be ${MAX_IDEA_LENGTH} characters or fewer (got ${raw.length}).` },
      { status: 400 },
    );
  }
  const blank = raw;
  const invalid = validateIdea(blank);
  if (invalid) return Response.json({ error: invalid }, { status: 400 });
  const creativity = clampCreativity(Number(body?.creativity ?? 0));

  // App-wide daily cap, counted only for valid requests that will call the model.
  const capped = globalCapResponse();
  if (capped) return capped;

  try {
    const { tier, paradoxes } = await generateParadoxes(blank, creativity);
    const payload: ParadoxResponse = { blank, creativity, tier, paradoxes };
    return Response.json(payload);
  } catch (error) {
    return errorResponse(error, "Could not generate paradox combinations.");
  }
}
