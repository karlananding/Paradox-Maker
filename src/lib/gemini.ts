import { GoogleGenAI } from "@google/genai";

/** Model IDs used across the app. */
export const MODELS = {
  reasoning: "gemini-4-hydrogen",
  embedding: "gemini-embedding-001",
  image: "gemini-3.1-flash-lite-image",
  imageFallback: "gemini-nano-banana-2.1",
} as const;

export class MissingApiKeyError extends Error {
  constructor() {
    super("GEMINI_API_KEY is not set. Copy .env.example to .env.local and add your key.");
    this.name = "MissingApiKeyError";
  }
}

let client: GoogleGenAI | null = null;

/**
 * Server-only Gemini client. Reads GEMINI_API_KEY from the server environment;
 * only API route handlers under src/app/api import modules that call this.
 */
export function getGemini(): GoogleGenAI {
  if (typeof window !== "undefined") {
    throw new Error("getGemini() must only run on the server.");
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new MissingApiKeyError();
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

/** True when the error looks like an HTTP 429 / quota error from the API. */
export function isRateLimitError(error: unknown): boolean {
  const e = error as { status?: number; code?: number; message?: string } | null;
  if (!e) return false;
  if (e.status === 429 || e.code === 429) return true;
  return /\b429\b|RESOURCE_EXHAUSTED|rate limit|quota/i.test(e.message ?? "");
}

/** True when the error says the requested model does not exist or is unavailable. */
export function isModelUnavailableError(error: unknown): boolean {
  const e = error as { status?: number; code?: number; message?: string } | null;
  if (!e) return false;
  if (e.status === 404 || e.code === 404) return true;
  return /\b404\b|NOT_FOUND|not found|is not supported|unsupported model/i.test(e.message ?? "");
}
