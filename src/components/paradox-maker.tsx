"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { MAX_IDEA_LENGTH } from "@/lib/input-guard";
import type { ImageResponse, Paradox, ParadoxResponse, VerifyResponse } from "@/lib/types";
import { CreativitySlider } from "./creativity-slider";
import { ExamplesShowcase } from "./examples-showcase";
import { type AsyncState, ParadoxCard } from "./paradox-card";

const SUGGESTIONS = ["Computing", "Butterfly Effect", "Murphy's Law", "Quadratic Formula", "Stoicism"];
const CARD_COUNT = 3;

class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new HttpError(data.error ?? `Request failed (${res.status})`, res.status);
  return data;
}

/** One client-side retry for network failures and 5xx responses (not 4xx such as quota limits). */
async function fetchImage(paradox: Paradox): Promise<string> {
  // The server reads the prompt from the signed token, not from the request.
  const body = { token: paradox.token };
  try {
    return (await postJson<ImageResponse>("/api/generate-image", body)).image;
  } catch (error) {
    const retryable = !(error instanceof HttpError) || error.status >= 500;
    if (!retryable) throw error;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return (await postJson<ImageResponse>("/api/generate-image", body)).image;
  }
}

const WIDE_QUERY = "(min-width: 640px)";

/** True at Tailwind's `sm` breakpoint and up. Server render and first paint assume narrow. */
function useIsWide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(WIDE_QUERY);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}

type CardExtras ={ image: AsyncState<string>; search: AsyncState<VerifyResponse> };

export function ParadoxMaker() {
  const [idea, setIdea] = useState("");
  const [creativity, setCreativity] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ParadoxResponse | null>(null);
  const [extras, setExtras] = useState<Record<string, CardExtras>>({});
  const runId = useRef(0);
  const inFlight = useRef(false);
  const wide = useIsWide();

  const patch = (run: number, id: string, update: Partial<CardExtras>) => {
    if (run !== runId.current) return; // ignore results from an older run
    setExtras((prev) => ({ ...prev, [id]: { ...prev[id], ...update } }));
  };

  /** Image and Google Search lookup run concurrently for each card. */
  const enrich = (run: number, p: Paradox) =>
    Promise.allSettled([
      fetchImage(p).then(
        (value) => patch(run, p.id, { image: { state: "done", value } }),
        (err: Error) => patch(run, p.id, { image: { state: "error", message: err.message } }),
      ),
      postJson<VerifyResponse>("/api/verify-search", { token: p.token }).then(
        (value) => patch(run, p.id, { search: { state: "done", value } }),
        (err: Error) => patch(run, p.id, { search: { state: "error", message: err.message } }),
      ),
    ]);

  const run = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const seed = idea.trim();
    // A ref, not state: two clicks before the next render must not both start a run.
    if (!seed || inFlight.current) return;
    inFlight.current = true;
    const current = ++runId.current;
    setLoading(true);
    setError(null);
    setResult(null);
    setExtras({});
    try {
      // 3 paradoxes: 2 "No Direct Match" + 1 "Direct/Similar Match", shuffled on the server.
      const data = await postJson<ParadoxResponse>("/api/paradox", { blank: seed, creativity });
      if (current !== runId.current) return;
      setResult(data);
      setExtras(
        Object.fromEntries(
          data.paradoxes.map((p) => [p.id, { image: { state: "loading" }, search: { state: "loading" } } as CardExtras]),
        ),
      );
      setLoading(false);
      // Paradoxes are on screen; images and search evidence load per card.
      void Promise.allSettled(data.paradoxes.map((p) => enrich(current, p)));
    } catch (err) {
      if (current !== runId.current) return;
      setError((err as Error).message);
      setLoading(false);
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-6 py-16 sm:py-24">
      <header className="flex max-w-4xl flex-col gap-5">
        <h1 className="text-6xl font-extrabold leading-[0.95] tracking-tight text-stone-900 sm:text-8xl">
          Paradox Maker
        </h1>
        <p className="max-w-2xl text-lg leading-relaxed text-stone-500">
          Enter a technology, theory, industry, etc. The engine skips the domains closest to it and pairs it with
          distant ones that might spark a breakthrough.
        </p>
      </header>

      <form onSubmit={run} className="flex flex-col gap-6 rounded-3xl border border-stone-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <label htmlFor="idea" className="text-xs font-medium uppercase tracking-[0.14em] text-stone-500">
              #Your Idea
            </label>
            <span
              data-testid="idea-counter"
              className={`text-[11px] tabular-nums ${idea.length >= MAX_IDEA_LENGTH ? "text-amber-700" : "text-stone-400"}`}
            >
              {idea.length}/{MAX_IDEA_LENGTH}
            </span>
          </div>
          <input
            id="idea"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder={wide ? "#Your Idea — e.g. Computing, Butterfly Effect, Stoicism…" : "#Your Idea"}
            maxLength={MAX_IDEA_LENGTH}
            autoComplete="off"
            className="w-full border-b-2 border-stone-200 bg-transparent pb-2 font-serif text-3xl text-stone-900 outline-none transition-colors placeholder:text-stone-300 focus:border-stone-900 sm:text-4xl"
          />
          <div className="-my-1.5 flex flex-wrap gap-x-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setIdea(s)}
                className="group inline-flex min-h-11 items-center"
              >
                {/* The visible pill stays small; the button around it is the 44px tap target. */}
                <span className="rounded-full border border-stone-200 px-3 py-1 text-xs text-stone-500 transition-colors group-hover:border-stone-900 group-hover:text-stone-900 group-focus-visible:border-stone-900">
                  {s}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-end">
          <CreativitySlider value={creativity} onChange={setCreativity} disabled={loading} />
          <button
            type="submit"
            disabled={!idea.trim() || loading}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-stone-900 px-7 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:bg-stone-300"
          >
            {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
            {loading ? "Colliding…" : "Run"}
          </button>
        </div>
        {loading && (
          <p className="text-xs text-stone-400" role="status">
            Generating 3 paradoxes and matching them against known paradoxes, laws, and principles…
          </p>
        )}
      </form>

      {error && (
        <p role="alert" className="-mt-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">
          {error}
        </p>
      )}

      {!result && !loading && <ExamplesShowcase />}

      {loading && (
        <div className="grid gap-6 md:grid-cols-3" aria-hidden>
          {Array.from({ length: CARD_COUNT }, (_, i) => (
            <div key={i} className="aspect-[3/5] animate-pulse rounded-2xl border border-stone-200 bg-stone-50" />
          ))}
        </div>
      )}

      {result && (
        <section className="flex flex-col gap-6" aria-label="Paradox combinations">
          <div className="flex flex-col gap-1 text-sm text-stone-500">
            <p>
              <span className="font-serif text-lg text-stone-900">{result.blank}</span> · {result.tier.label} — excluded
              the closest {result.tier.excludeTopPercent}% of domains, sampled from the {result.tier.band.min}–
              {result.tier.band.max} similarity percentile band.
            </p>
            <p>Two original syntheses and one link to an established paradox, law, or principle.</p>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {result.paradoxes.map((p, i) => (
              <ParadoxCard
                key={p.id}
                index={i}
                blank={result.blank}
                paradox={p}
                image={extras[p.id]?.image ?? { state: "loading" }}
                search={extras[p.id]?.search ?? { state: "loading" }}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
