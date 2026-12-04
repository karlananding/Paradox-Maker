# Paradox Maker

Enter a technology, theory, industry, etc. (`#Your Idea`). Paradox Maker skips the domains semantically closest to it, samples distant ones, and asks Gemini for exactly 3 paradoxes. Two are original syntheses with no direct match, and one links to an established paradox, law, or principle. Every card is illustrated with Nano Banana and shows related existing work from live Google Search.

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

Put your key from [Google AI Studio](https://aistudio.google.com/apikey) and a random signing secret in `.env.local`:

```
GEMINI_API_KEY=your-key
RUN_TOKEN_SECRET=long-random-string
```

Generate the secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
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

   15–20 domains are drawn at random from the band.
3. **3 paradoxes, fixed distribution** (`/api/paradox`). `gemini-4-hydrogen` returns exactly 3 paradoxes using a JSON schema. Each one has `title`, `paradox_statement`, `explanation`, `match_status`, `matched_reference`, `match_reasoning` (plus `partnerDomain`, `imagePrompt`, `needsBackground`). The split is always 2 × `"No Direct Match"` (novel, previously unnamed paradoxes, with `matched_reference` and `match_reasoning` set to `null`) and 1 × `"Direct Match"` or `"Similar Match"`, which names an established paradox, law, or principle (for example Jevons Paradox or the Cobra Effect) and explains the link. `validateParadoxes` enforces the count, the split, and the null rules, with one retry. The server then shuffles the 3 so the matched card's position varies.
4. **Cards**. Each card shows a badge at the top: Direct Match (emerald), Similar Match (indigo), or "No Direct Match • Original Synthesis" (subtle slate/violet). The matched card has a callout with the reference name and the reasoning.
5. **Images and Google Search evidence**. For every card, the browser requests an image (`/api/generate-image`) and a Google Search lookup (`/api/verify-search`) at the same time. Network errors and 5xx responses on images are retried once. The search results appear as a neutral "Existing work on Google" summary with source links. The match badge, not the search, is the card's verdict.
   - **How the lookup works** (`src/lib/search-verifier.ts`): Step 1 runs Google Search grounding in plain-text mode, and Step 2 summarizes it without tools. Source links come only from the grounding metadata, never from model text.
6. **Image generation** (`src/lib/image-generator.ts`). Image-only output (`responseModalities: ["IMAGE"]`), `imageSize: "1K"`, `aspectRatio: "1:1"`. Unless `needsBackground` is true, the prompt forces an isolated subject on a white background. Transient errors are retried once, then the fallback model is tried. If no image can be made, the card shows a typographic "Idea × Domain" panel instead of an empty slot.

No request passes `temperature`, `topP`, or `topK`.

## Sharing and portfolio

- **Copy Idea.** Each card has a button that copies a plain-text summary to the clipboard: title, pairing, paradox, rationale, match status, Google sources, and an attribution line. There is no URL sharing.
- **Header.** "← gunukim.com" links back to the portfolio. "How It Works" opens a modal that explains the three-stage architecture.
- **Previews.** `metadataBase` is `https://paradoxmaker.gunukim.com`. Open Graph and Twitter metadata are set in `layout.tsx`, and `opengraph-image.tsx` generates the 1200×630 preview card.

## Protection and fair use

- **Ownership.** Every page has a footer reading "© 2026 Paradox Maker by Gunu Kim. All rights reserved.", with a link to the [Terms of Service](src/app/terms/page.tsx) at `/terms` and a note that AI outputs are for brainstorming only. The terms cover IP ownership, a ban on scraping, reverse engineering, prompt extraction and AI training, a personal, educational and portfolio-evaluation license, a warning not to submit confidential or personal data, and New Jersey governing law.
- **AI crawlers.** [`public/robots.txt`](public/robots.txt) disallows GPTBot, ClaudeBot, anthropic-ai, Google-Extended, CCBot, Bytespider, Omgilibot, and FacebookBot. All other agents may crawl pages but not `/api/`. Compliance with robots.txt is voluntary for crawlers.
- **Rate limits** ([`src/lib/rate-limit.ts`](src/lib/rate-limit.ts)), per IP:

  | Endpoint | Per minute | Per day |
  |---|---|---|
  | `/api/paradox` | 5 per IP | 30 per IP, 150 total |
  | `/api/generate-image`, `/api/verify-search` (each) | 20 per IP | 120 per IP |

  One run makes 3 image and 3 search requests, so a normal run never reaches the image or search limits. The 150-per-day total for `/api/paradox` caps billing across all visitors. The idea is limited to 80 characters in both the input field and the API. Over a limit, the API returns HTTP 429 with a `Retry-After` header and a friendly message. Counters live in memory, so on Vercel each warm instance counts separately. For a strict global limit, back the `RateLimiter` with a shared store such as Upstash Redis.
- **Prompt guardrails.** The system prompts live only in `server-only` modules (`paradox-engine.ts`, `search-verifier.ts`, `image-generator.ts`, `gemini.ts`), so importing them into client code fails the build. The idea field accepts letters, digits, spaces, and light punctuation, and obvious injection or prompt-extraction phrases are refused ([`src/lib/input-guard.ts`](src/lib/input-guard.ts)). The model also receives the idea inside `<idea>` tags and is told to treat it as data and never reveal its instructions. The search prompts wrap every field in `<concept>` and `<findings>` tags with angle brackets stripped.
- **Signed card tokens** ([`src/lib/run-token.ts`](src/lib/run-token.ts)). `/api/paradox` signs each card's image prompt and search fields with HMAC-SHA256 (`RUN_TOKEN_SECRET`, 10-minute expiry). `/api/generate-image` and `/api/verify-search` accept only a valid token, use the signed fields instead of anything the client sends, and allow each token twice (one try plus one retry). Both routes also have app-wide caps of 450 per day. So they can't be used directly as a general image generator or search proxy.
- **Output limits.** `maxOutputTokens` is 4096 for generation, 1024 for search step 1, and 256 for the verdict step.
- **Security headers** (`next.config.ts`). CSP (the "Without Nonces" variant, which keeps pages static), HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy and Permissions-Policy. `X-Powered-By` is off.

## Deploying to Vercel

Import the repository and set `GEMINI_API_KEY` and `RUN_TOKEN_SECRET` under **Project → Settings → Environment Variables**. Without `RUN_TOKEN_SECRET`, every run fails with "The server is not configured yet." AI routes export `maxDuration = 60` and run on the Node.js runtime. With Cache Components enabled, Node.js is the only runtime, and Next.js rejects an explicit `runtime` export.
