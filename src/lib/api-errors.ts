import { MissingApiKeyError, isRateLimitError } from "./gemini";

/** Map a server error to a JSON response without leaking internals. */
export function errorResponse(error: unknown, fallback: string): Response {
  if (error instanceof MissingApiKeyError) {
    return Response.json({ error: error.message }, { status: 500 });
  }
  if (isRateLimitError(error)) {
    return Response.json({ error: "Gemini rate limit reached. Wait a moment and try again." }, { status: 429 });
  }
  console.error(fallback, error);
  return Response.json({ error: fallback }, { status: 502 });
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function str(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  return s.length > 0 && s.length <= max ? s : null;
}
