import { errorResponse, readJson } from "@/lib/api-errors";
import { generateImage } from "@/lib/image-generator";
import { enrichmentLimiter, globalCapResponse, globalImageLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { imageTokenUses, requireCard } from "@/lib/run-token";
import type { ImageResponse } from "@/lib/types";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = rateLimitResponse(enrichmentLimiter, request, "image");
  if (limited) return limited;

  // Only cards signed by /api/paradox; the prompt comes from the signed payload, never the client.
  const body = await readJson(request);
  const card = requireCard(body?.token, imageTokenUses);
  if (card instanceof Response) return card;

  const capped = globalCapResponse(globalImageLimiter, "Visuals have reached today's limit. Please try again tomorrow.");
  if (capped) return capped;

  try {
    const { dataUrl, model } = await generateImage(card.imagePrompt, card.needsBackground);
    const payload: ImageResponse = { image: dataUrl, model };
    return Response.json(payload);
  } catch (error) {
    return errorResponse(error, "Image generation failed.");
  }
}
