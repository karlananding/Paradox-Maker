import { errorResponse, readJson } from "@/lib/api-errors";
import { enrichmentLimiter, globalCapResponse, globalSearchLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { requireCard, searchTokenUses } from "@/lib/run-token";
import { verifyCombination } from "@/lib/search-verifier";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = rateLimitResponse(enrichmentLimiter, request, "verify");
  if (limited) return limited;

  // Only cards signed by /api/paradox; every search field comes from the signed payload.
  const body = await readJson(request);
  const card = requireCard(body?.token, searchTokenUses);
  if (card instanceof Response) return card;

  const capped = globalCapResponse(globalSearchLimiter, "Search checks have reached today's limit. Please try again tomorrow.");
  if (capped) return capped;

  try {
    return Response.json(
      await verifyCombination({
        title: card.title,
        blank: card.blank,
        partnerDomain: card.partnerDomain,
        rationale: card.rationale,
      }),
    );
  } catch (error) {
    return errorResponse(error, "Search verification failed.");
  }
}
