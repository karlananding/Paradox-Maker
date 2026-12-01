import { errorResponse, readJson, str } from "@/lib/api-errors";
import { looksLikePromptInjection } from "@/lib/input-guard";
import { enrichmentLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { verifyCombination } from "@/lib/search-verifier";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = rateLimitResponse(enrichmentLimiter, request, "verify");
  if (limited) return limited;

  const body = await readJson(request);
  const title = str(body?.title, 200);
  const blank = str(body?.blank, 80);
  const partnerDomain = str(body?.partnerDomain, 120);
  const rationale = str(body?.rationale, 1500);
  if (!title || !blank || !partnerDomain || !rationale) {
    return Response.json({ error: "title, blank, partnerDomain and rationale are required." }, { status: 400 });
  }
  if ([title, blank, partnerDomain, rationale].some((t) => looksLikePromptInjection(t))) {
    return Response.json({ error: "Request rejected." }, { status: 400 });
  }

  try {
    return Response.json(await verifyCombination({ title, blank, partnerDomain, rationale }));
  } catch (error) {
    return errorResponse(error, "Search verification failed.");
  }
}
