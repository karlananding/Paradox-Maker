import { errorResponse, readJson, str } from "@/lib/api-errors";
import { validateIdea } from "@/lib/input-guard";
import { clampCreativity, generateParadoxes } from "@/lib/paradox-engine";
import { generationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import type { ParadoxResponse } from "@/lib/types";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  // Every request counts toward the per-IP limit (5/min, 30/day), valid or not.
  const limited = rateLimitResponse(generationLimiter, request, "paradox");
  if (limited) return limited;

  const body = await readJson(request);
  const blank = str(body?.blank, 80);
  if (!blank) {
    return Response.json({ error: "Enter your idea: a technology, theory, industry, etc. (1–80 characters)." }, { status: 400 });
  }
  const invalid = validateIdea(blank);
  if (invalid) return Response.json({ error: invalid }, { status: 400 });
  const creativity = clampCreativity(Number(body?.creativity ?? 0));

  try {
    const { tier, paradoxes } = await generateParadoxes(blank, creativity);
    const payload: ParadoxResponse = { blank, creativity, tier, paradoxes };
    return Response.json(payload);
  } catch (error) {
    return errorResponse(error, "Could not generate paradox combinations.");
  }
}
