/**
 * Shared embedding settings and a compact codec for the precomputed domain-pool
 * embeddings in src/data/domain-embeddings.json.
 *
 * No imports and no TS-only runtime syntax: scripts/embed-domains.ts loads this
 * file directly with Node's type stripping.
 */

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_TASK_TYPE = "SEMANTIC_SIMILARITY";
export const EMBEDDING_DIMENSIONS = 768;
export const EMBEDDING_ENCODING = "int8-base64-maxabs";

export interface EmbeddingFile {
  model: string;
  taskType: string;
  dimensions: number;
  encoding: string;
  generatedAt: string;
  /** Domain name -> base64 of an int8 vector (scaled so the largest |component| is 127). */
  items: Record<string, string>;
}

/** True when a stored file was produced with the settings the app embeds #Blank with. */
export function isCompatible(file: Pick<EmbeddingFile, "model" | "taskType" | "dimensions" | "encoding">): boolean {
  return (
    file.model === EMBEDDING_MODEL &&
    file.taskType === EMBEDDING_TASK_TYPE &&
    file.dimensions === EMBEDDING_DIMENSIONS &&
    file.encoding === EMBEDDING_ENCODING
  );
}

/**
 * Quantize to int8 using the vector's largest |component| as full scale. Cosine
 * similarity ignores vector length, so the scale is not stored: decoded vectors
 * are proportional to the originals. Pairwise cosine similarity changes by about 1e-3.
 */
export function encodeVector(vector: readonly number[]): string {
  let maxAbs = 0;
  for (const v of vector) maxAbs = Math.max(maxAbs, Math.abs(v));
  const scale = maxAbs > 0 ? 127 / maxAbs : 0;
  const bytes = new Int8Array(vector.length);
  for (let i = 0; i < vector.length; i++) {
    bytes[i] = Math.max(-127, Math.min(127, Math.round(vector[i] * scale)));
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

/** Decode to a vector proportional to the original (use with cosine similarity only). */
export function decodeVector(encoded: string): number[] {
  const buf = Buffer.from(encoded, "base64");
  const bytes = new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  return Array.from(bytes, (b) => b / 127);
}
