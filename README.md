# Paradox Maker

Enter a technology, theory, industry, etc. (`#Your Idea`). Paradox Maker skips the domains semantically closest to it, samples distant ones, and asks Gemini for 7 provocative but innovation-fertile combinations. It checks each one against live Google Search and shows the best 3, at least 2 of them with no direct existing match. Every card is illustrated with Nano Banana.

## Stack

- Next.js 16 (App Router, TypeScript, Node.js runtime for all AI routes)
- Tailwind CSS 4 + Lucide icons
- `@google/genai` SDK
  - `gemini-4-hydrogen`: structuring combinations and search-grounded verification
  - `gemini-embedding-001`: semantic distance filtering
  - `gemini-3.1-flash-lite-image` (fallback `gemini-nano-banana-2.1`): visual concepts

## Setup

Requires Node.js 20.9 or newer.

```powershell
npm install
Copy-Item .env.example .env.local
```

Put your key from [Google AI Studio](https://aistudio.google.com/apikey) in `.env.local`:

```
GEMINI_API_KEY=your-key
```

Then run:

```powershell
npm run dev
```

and open http://localhost:3000.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run embed:domains` | Precompute domain-pool embeddings into `src/data/domain-embeddings.json`. Rerun after editing `src/lib/domain-pool.ts`; only new domains are embedded. |

## Gemini API tier

The free tier is not enough for every feature:

- **Embeddings.** The free tier allows 100 embedded texts per minute, so the 211-domain pool can't be embedded during a request. It ships precomputed in `src/data/domain-embeddings.json` (int8-quantized, about 220 KB), and each run embeds only your idea. `npm run embed:domains` is throttled to stay under the limit.
- **Google Search grounding** and **Nano Banana image generation** return HTTP 429 on free-tier keys (quota 0). Cards then show "Search unavailable" or "Visual unavailable", and the ideas still render. Enable billing on the key's Google Cloud project to turn these on.
- `gemini-4-hydrogen` sometimes returns HTTP 503 (high demand). The client retries once, then the UI asks you to try again. It does not wait out the SDK's default 60-second backoff.

## How it works

1. **Semantic exclusion** (`src/lib/paradox-engine.ts`). The curated pool (`src/lib/domain-pool.ts`, 200+ domains) is loaded from precomputed embeddings in `src/data/domain-embeddings.json`; each run embeds only your idea (plus any domain missing from that file). Domains are ranked by cosine similarity. The closest 10% are always excluded.
2. **Creativity slider** (`src/lib/creativity.ts`). Maps 0–100 to a similarity-percentile band, interpolated linearly between:

   | Slider | Excludes | Samples from |
   |---|---|---|
   | 0 | top 10% | 65–90th percentile |
   | 50 | top 40% | 30–60th percentile |
   | 100 | top 70% | 0–30th percentile |

   15–20 domains are drawn at random from the band. `gemini-4-hydrogen` proposes 7 candidates, ranked best first, using a JSON schema. It is told to favor unbuilt pairings over established fields, and to give every candidate a concrete visual metaphor. The output is validated (exactly 7, distinct, partners from the sample, image prompt present) with one retry.
3. **Novelty selection** (`/api/paradox`). All 7 candidates are search-verified at the same time, each with a 20-second budget. `selectFinalCombinations` keeps 3 cards: at least 2 are "No Direct Match" whenever the search allows it, and at most 1 is "Similar Concepts Found". Unverified candidates (search unavailable) are preferred over similar ones. The response includes `noveltyTargetMet`, so the UI can say when search could not confirm enough novel candidates.
4. **Images**. The browser requests an image for every one of the 3 cards at once (`/api/generate-image`, `Promise.allSettled`). Network errors and 5xx responses are retried once in the browser.
5. **Search verification** (`src/lib/search-verifier.ts`). Step 1 runs Google Search grounding in plain-text mode. Step 2 classifies that text into a verdict without tools. Source links come only from the grounding metadata, never from model text. Rate limits and empty results degrade to a "Search unavailable" or "Novel" badge. `/api/verify-search` exposes the same check on its own.
6. **Image generation** (`src/lib/image-generator.ts`). Image-only output (`responseModalities: ["IMAGE"]`), `imageSize: "1K"`, `aspectRatio: "1:1"`. Unless `needsBackground` is true, the prompt forces an isolated subject on a white background. Transient errors are retried once, then the fallback model is tried. If no image can be made, the card shows a typographic "Idea × Domain" panel instead of an empty slot.

No request passes `temperature`, `topP`, or `topK`.

## Deploying to Vercel

Import the repository and set `GEMINI_API_KEY` under **Project → Settings → Environment Variables**. AI routes export `maxDuration = 60` and run on the Node.js runtime. With Cache Components enabled, Node.js is the only runtime, and Next.js rejects an explicit `runtime` export.
