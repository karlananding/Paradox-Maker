import "server-only";
import { MODELS, getGemini, isModelUnavailableError, isOverloadedError } from "./gemini";

export const ISOLATED_SUBJECT_CLAUSE =
  "Minimalist editorial illustration isolated on a pure solid white background, NO background scenery, NO environment, subject only";

export const MAX_IMAGE_PROMPT_LENGTH = 1200;

/** Build the final prompt. Unless a background is needed, force an isolated subject on white. */
export function buildImagePrompt(imagePrompt: string, needsBackground: boolean): string {
  const subject = imagePrompt.trim().slice(0, MAX_IMAGE_PROMPT_LENGTH);
  const style = needsBackground
    ? "Minimalist editorial illustration, restrained palette, simple uncluttered scene"
    : ISOLATED_SUBJECT_CLAUSE;
  return `${subject}\n\n${style}. No text, no letters, no logos.`;
}

export interface GeneratedImage {
  dataUrl: string;
  model: string;
}

async function generateWith(model: string, prompt: string): Promise<GeneratedImage> {
  const ai = getGemini();
  const res = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      // Image-only output: no extra text or thinking tokens.
      responseModalities: ["IMAGE"],
      imageConfig: { imageSize: "1K", aspectRatio: "1:1" },
    },
  });
  const parts = res.candidates?.[0]?.content?.parts ?? [];
  const image = parts.find((p) => p.inlineData?.data);
  if (!image?.inlineData?.data) {
    const reason = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? "no image returned";
    throw new NoImageError(`Image generation failed: ${reason}`);
  }
  const mime = image.inlineData.mimeType ?? "image/png";
  return { dataUrl: `data:${mime};base64,${image.inlineData.data}`, model };
}

class NoImageError extends Error {}

/** Errors worth one more attempt: server errors, network failures, or a response with no image. */
export function isTransientImageError(error: unknown): boolean {
  if (error instanceof NoImageError || isOverloadedError(error)) return true;
  const e = error as { status?: number; code?: number; message?: string } | null;
  const status = e?.status ?? e?.code;
  if (typeof status === "number" && status >= 500) return true;
  return /\b50[0-4]\b|INTERNAL|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network/i.test(e?.message ?? "");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Generate a 1K square image. A transient failure is retried once on the primary
 * model; if the primary still fails (or is unavailable/overloaded), the fallback
 * model is tried once. Quota errors (429) are not retried: they will not clear in seconds.
 */
export async function generateImage(imagePrompt: string, needsBackground: boolean): Promise<GeneratedImage> {
  const prompt = buildImagePrompt(imagePrompt, needsBackground);
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await generateWith(MODELS.image, prompt);
    } catch (error) {
      lastError = error;
      if (!isTransientImageError(error)) break;
      if (attempt === 0) await sleep(1000);
    }
  }
  if (isTransientImageError(lastError) || isModelUnavailableError(lastError)) {
    return generateWith(MODELS.imageFallback, prompt);
  }
  throw lastError;
}
