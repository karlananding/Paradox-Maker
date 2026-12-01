"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import type { ImageResponse, ParadoxCombination, ParadoxResponse, VerifyResponse } from "@/lib/types";
import { CreativitySlider } from "./creativity-slider";
import { type AsyncState, ParadoxCard } from "./paradox-card";

const EXAMPLES = ["Computing", "Biotechnology", "Supply Chain"];

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

type CardExtras = { verify: AsyncState<VerifyResponse>; image: AsyncState<string> };

export function ParadoxMaker() {
  const [blank, setBlank] = useState("");
  const [creativity, setCreativity] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ParadoxResponse | null>(null);
  const [extras, setExtras] = useState<Record<string, CardExtras>>({});
  const runId = useRef(0);

  const patch = (run: number, id: string, update: Partial<CardExtras>) => {
    if (run !== runId.current) return; // ignore results from an older run
    setExtras((prev) => ({ ...prev, [id]: { ...prev[id], ...update } }));
  };

  /** Search verification and image generation run concurrently per card. */
  const enrich = (run: number, seed: string, combo: ParadoxCombination) => {
    const verify = postJson<VerifyResponse>("/api/verify-search", {
      title: combo.title,
      blank: seed,
      partnerDomain: combo.partnerDomain,
      rationale: combo.rationale,
    }).then(
      (value) => patch(run, combo.id, { verify: { state: "done", value } }),
      (e: Error) => patch(run, combo.id, { verify: { state: "error", message: e.message } }),
    );
    const image = combo.hasVisualMetaphor
      ? postJson<ImageResponse>("/api/generate-image", {
          imagePrompt: combo.imagePrompt,
          needsBackground: combo.needsBackground,
        }).then(
          (value) => patch(run, combo.id, { image: { state: "done", value: value.image } }),
          (e: Error) => patch(run, combo.id, { image: { state: "error", message: e.message } }),
        )
      : Promise.resolve();
    return Promise.allSettled([verify, image]);
  };

  const run = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const seed = blank.trim();
    if (!seed || loading) return;
    const current = ++runId.current;
    setLoading(true);
    setError(null);
    setResult(null);
    setExtras({});
    try {
      const data = await postJson<ParadoxResponse>("/api/paradox", { blank: seed, creativity });
      if (current !== runId.current) return;
      setResult(data);
      setExtras(
        Object.fromEntries(
          data.combinations.map((c) => [
            c.id,
            { verify: { state: "loading" }, image: c.hasVisualMetaphor ? { state: "loading" } : { state: "idle" } },
          ]),
        ),
      );
      setLoading(false);
      // Ideas are on screen; enrich every card in the background.
      void Promise.allSettled(data.combinations.map((c) => enrich(current, data.blank, c)));
    } catch (err) {
      if (current !== runId.current) return;
      setError((err as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-6 py-16 sm:py-24">
      <header className="flex max-w-3xl flex-col gap-4">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-stone-400">Paradox Maker</p>
        <h1 className="font-serif text-5xl leading-[1.05] text-stone-900 sm:text-6xl">
          Collide your field with the one it never meets.
        </h1>
        <p className="max-w-xl text-base leading-relaxed text-stone-500">
          Enter a technology, theory, or industry. The engine skips the domains closest to it and pairs it with
          distant ones that might spark a breakthrough.
        </p>
      </header>

      <form onSubmit={run} className="flex flex-col gap-6 rounded-3xl border border-stone-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-2">
          <label htmlFor="blank" className="text-xs font-medium uppercase tracking-[0.14em] text-stone-500">
            #Blank
          </label>
          <input
            id="blank"
            value={blank}
            onChange={(e) => setBlank(e.target.value)}
            placeholder="Computing, Biotechnology, Supply Chain…"
            maxLength={80}
            autoComplete="off"
            className="w-full border-b-2 border-stone-200 bg-transparent pb-2 font-serif text-3xl text-stone-900 outline-none transition-colors placeholder:text-stone-300 focus:border-stone-900 sm:text-4xl"
          />
          <div className="flex flex-wrap gap-2 pt-1">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setBlank(ex)}
                className="rounded-full border border-stone-200 px-3 py-1 text-xs text-stone-500 transition-colors hover:border-stone-900 hover:text-stone-900"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-end">
          <CreativitySlider value={creativity} onChange={setCreativity} disabled={loading} />
          <button
            type="submit"
            disabled={!blank.trim() || loading}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-stone-900 px-7 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:bg-stone-300"
          >
            {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
            {loading ? "Colliding…" : "Run"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">
          {error}
        </p>
      )}

      {loading && (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-hidden>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl border border-stone-200 bg-stone-50" />
          ))}
        </div>
      )}

      {result && (
        <section className="flex flex-col gap-6" aria-label="Paradox combinations">
          <p className="text-sm text-stone-500">
            <span className="font-serif text-lg text-stone-900">{result.blank}</span> · {result.tier.label} — excluded
            the closest {result.tier.excludeTopPercent}% of domains, sampled from the {result.tier.band.min}–
            {result.tier.band.max} similarity percentile band.
          </p>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {result.combinations.map((combo, i) => (
              <ParadoxCard
                key={combo.id}
                index={i}
                blank={result.blank}
                combo={combo}
                verify={extras[combo.id]?.verify ?? { state: "loading" }}
                image={extras[combo.id]?.image ?? { state: "idle" }}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
