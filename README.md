# Paradox Maker

Enter a technology, theory, or industry (`#Blank`). Paradox Maker skips the domains semantically closest to it, samples distant ones, and asks Gemini for five provocative but innovation-fertile combinations. Each card is then checked against live Google Search and, when the idea has a clear visual metaphor, illustrated with Nano Banana.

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

## How it works

1. **Semantic exclusion** (`src/lib/paradox-engine.ts`). The curated pool (`src/lib/domain-pool.ts`, 200+ domains) is embedded once per server instance and kept in memory; each run embeds only `#Blank`. Domains are ranked by cosine similarity. The closest 10% are always excluded.
2. **Creativity slider** (`src/lib/creativity.ts`). Maps 0–100 to a similarity-percentile band, interpolated linearly between:

   | Slider | Excludes | Samples from |
   |---|---|---|
   | 0 | top 10% | 65–90th percentile |
   | 50 | top 40% | 30–60th percentile |
   | 100 | top 70% | 0–30th percentile |

   15–20 domains are drawn at random from the band. `gemini-4-hydrogen` picks the best five using a JSON schema, and the output is validated (exactly five, distinct, partners from the sample) with one retry.
3. **Progressive enrichment**. `/api/paradox` returns the five ideas first. The browser then calls `/api/verify-search` and, if `hasVisualMetaphor` is true, `/api/generate-image` for every card at once (`Promise.allSettled`). Each route stays well under Vercel's 60-second limit.
4. **Search verification** (`src/lib/search-verifier.ts`). Step 1 runs Google Search grounding in plain-text mode. Step 2 classifies that text into a verdict without tools. Source links come only from the grounding metadata, never from model text. Rate limits and empty results degrade to a "Search unavailable" or "Novel" badge.
5. **Images** (`src/lib/image-generator.ts`). Image-only output (`responseModalities: ["IMAGE"]`), `imageSize: "1K"`, `aspectRatio: "1:1"`. Unless `needsBackground` is true, the prompt forces an isolated subject on a white background.

No request passes `temperature`, `topP`, or `topK`.

## Deploying to Vercel

Import the repository and set `GEMINI_API_KEY` under **Project → Settings → Environment Variables**. AI routes export `maxDuration = 60` and run on the Node.js runtime. With Cache Components enabled, Node.js is the only runtime, and Next.js rejects an explicit `runtime` export.
