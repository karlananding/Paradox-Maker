/**
 * Precompute domain-pool embeddings into src/data/domain-embeddings.json so each
 * request only embeds #Blank.
 *
 *   npm run embed:domains
 *
 * Reads GEMINI_API_KEY from the environment or .env.local. Only domains missing
 * from the file are embedded, and progress is saved after every batch, so the
 * script can be re-run safely. Batches are throttled for the free tier, which
 * counts every embedded text as one request (100 per minute).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { GoogleGenAI } from "@google/genai";
import { DOMAIN_NAMES } from "../src/lib/domain-pool.ts";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_ENCODING,
  EMBEDDING_MODEL,
  EMBEDDING_TASK_TYPE,
  type EmbeddingFile,
  encodeVector,
  isCompatible,
} from "../src/lib/embedding-codec.ts";

const FILE = new URL("../src/data/domain-embeddings.json", import.meta.url);
const BATCH = 45;
const PAUSE_MS = 30_000; // 45 texts per 30 s stays under 100 per minute

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error("GEMINI_API_KEY is not set (add it to .env.local).");
  process.exit(1);
}
const ai = new GoogleGenAI({ apiKey });

function load(): EmbeddingFile {
  const fresh: EmbeddingFile = {
    model: EMBEDDING_MODEL,
    taskType: EMBEDDING_TASK_TYPE,
    dimensions: EMBEDDING_DIMENSIONS,
    encoding: EMBEDDING_ENCODING,
    generatedAt: "",
    items: {},
  };
  try {
    const file = JSON.parse(readFileSync(FILE, "utf8")) as EmbeddingFile;
    return isCompatible(file) ? file : fresh;
  } catch {
    return fresh;
  }
}

function save(file: EmbeddingFile) {
  // Keep only current pool names, in pool order, for stable diffs.
  const items: Record<string, string> = {};
  for (const name of DOMAIN_NAMES) if (file.items[name]) items[name] = file.items[name];
  writeFileSync(FILE, JSON.stringify({ ...file, generatedAt: new Date().toISOString(), items }, null, 2) + "\n");
}

function retryDelayMs(error: unknown): number | null {
  const message = error instanceof Error ? error.message : String(error);
  if (!/429|RESOURCE_EXHAUSTED/.test(message)) return null;
  const match = message.match(/retry in ([\d.]+)s/i) ?? message.match(/"retryDelay":"(\d+)s"/);
  return (match ? Math.ceil(Number(match[1])) + 2 : 60) * 1000;
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: texts,
        config: { taskType: EMBEDDING_TASK_TYPE, outputDimensionality: EMBEDDING_DIMENSIONS },
      });
      const vectors = res.embeddings?.map((e) => e.values ?? []) ?? [];
      if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
        throw new Error(`Got ${vectors.length} vectors for ${texts.length} texts`);
      }
      return vectors;
    } catch (error) {
      const wait = retryDelayMs(error);
      if (wait === null || attempt >= 4) throw error;
      console.log(`  rate limited, waiting ${Math.round(wait / 1000)} s…`);
      await sleep(wait);
    }
  }
}

const file = load();
const missing = DOMAIN_NAMES.filter((name) => !file.items[name]);
console.log(`${DOMAIN_NAMES.length} domains, ${missing.length} to embed.`);

for (let i = 0; i < missing.length; i += BATCH) {
  if (i > 0) await sleep(PAUSE_MS);
  const batch = missing.slice(i, i + BATCH);
  const vectors = await embedBatch(batch);
  batch.forEach((name, j) => (file.items[name] = encodeVector(vectors[j])));
  save(file);
  console.log(`  ${Math.min(i + BATCH, missing.length)}/${missing.length} saved`);
}

console.log("Done:", FILE.pathname);
