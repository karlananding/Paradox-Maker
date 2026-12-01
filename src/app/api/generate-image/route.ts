import { errorResponse, readJson, str } from "@/lib/api-errors";
import { MAX_IMAGE_PROMPT_LENGTH, generateImage } from "@/lib/image-generator";
import { looksLikePromptInjection } from "@/lib/input-guard";
import { enrichmentLimiter, rateLimitResponse } from "@/lib/rate-limit";
import type { ImageResponse } from "@/lib/types";

// Node.js runtime: the only runtime with Cache Components on (a `runtime` export is rejected at build).
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = rateLimitResponse(enrichmentLimiter, request, "image");
  if (limited) return limited;

  const body = await readJson(request);
  const imagePrompt = str(body?.imagePrompt, MAX_IMAGE_PROMPT_LENGTH);
  if (!imagePrompt) {
    return Response.json({ error: "imagePrompt is required." }, { status: 400 });
  }
  if (looksLikePromptInjection(imagePrompt)) {
    return Response.json({ error: "Request rejected." }, { status: 400 });
  }
  const needsBackground = body?.needsBackground === true;

  try {
    const { dataUrl, model } = await generateImage(imagePrompt, needsBackground);
    const payload: ImageResponse = { image: dataUrl, model };
    return Response.json(payload);
  } catch (error) {
    return errorResponse(error, "Image generation failed.");
  }
}
