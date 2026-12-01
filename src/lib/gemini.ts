import "server-only";
import { GoogleGenAI } from "@google/genai";

/** Model IDs used across the app. */
export const MODELS = {
  reasoning: "gemini-4-hydrogen",
  // Embedding model and settings live in embedding-codec.ts (shared with scripts/embed-domains.ts).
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
  // The SDK default (5 attempts, up to 60 s backoff) can outlast a 60 s serverless
  // function on 429/503. One quick retry keeps every route inside its budget.
  client ??= new GoogleGenAI({
    apiKey,
    httpOptions: { retryOptions: { attempts: 2, initialDelay: 1, maxDelay: 4 } },
  });
  return client;
}

/** True when the model is overloaded or temporarily unavailable (HTTP 503). */
export function isOverloadedError(error: unknown): boolean {
  const e = error as { status?: number; code?: number; message?: string } | null;
  if (!e) return false;
  if (e.status === 503 || e.code === 503) return true;
  return /\b503\b|UNAVAILABLE|high demand|overloaded/i.test(e.message ?? "");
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
