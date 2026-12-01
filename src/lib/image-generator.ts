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
    throw new Error(`Image generation failed: ${reason}`);
  }
  const mime = image.inlineData.mimeType ?? "image/png";
  return { dataUrl: `data:${mime};base64,${image.inlineData.data}`, model };
}

/** Generate a 1K square image; falls back to the secondary model if the primary is unavailable. */
export async function generateImage(imagePrompt: string, needsBackground: boolean): Promise<GeneratedImage> {
  const prompt = buildImagePrompt(imagePrompt, needsBackground);
  try {
    return await generateWith(MODELS.image, prompt);
  } catch (error) {
    if (!isModelUnavailableError(error) && !isOverloadedError(error)) throw error;
    return generateWith(MODELS.imageFallback, prompt);
  }
}
