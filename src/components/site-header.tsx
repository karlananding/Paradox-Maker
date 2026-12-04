"use client";

import { ArrowLeft, Info, X } from "lucide-react";
import { useRef } from "react";

const STAGES = [
  {
    title: "Semantic Top-10% Exclusion",
    body: (
      <>
        Your idea and a curated pool of 200+ technologies, theories, and industries are embedded with{" "}
        <code className="rounded bg-stone-100 px-1 py-0.5 text-[13px]">gemini-embedding-001</code>. Cosine similarity
        ranks every domain by closeness, and the closest, most obvious 10% are always discarded.
      </>
    ),
  },
  {
    title: "Controlled Cross-Domain Collision",
    body: (
      <>
        The Creativity Slider moves the sampling band from moderately distant (65–90th percentile) to the most distant
        domains (0–30th). 15–20 domains are drawn from that band, and the model collides #Your Idea with them into
        exactly 3 paradoxes, using a validated JSON schema.
      </>
    ),
  },
  {
    title: "2-Step Search Verification & Visual Metaphor",
    body: (
      <>
        Each run returns 2 original syntheses (No Direct Match) and 1 link to an established paradox, law, or
        principle (Direct or Similar Match). Each card then checks live Google Search in two steps (a grounded search,
        then a summary without tools) and lists only cited sources. Nano Banana renders an isolated editorial visual
        for every card.
      </>
    ),
  },
];

export function SiteHeader() {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <header className="border-b border-stone-200/70">
      <nav className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-1.5 text-sm">
        <a
          href="https://gunukim.com"
          className="inline-flex min-h-11 items-center gap-1.5 text-stone-500 transition-colors hover:text-stone-900"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          gunukim.com
        </a>
        <button
          type="button"
          onClick={() => dialog.current?.showModal()}
          className="group inline-flex min-h-11 items-center"
        >
          {/* Visible pill unchanged; the button around it is the 44px tap target. */}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 transition-colors group-hover:border-stone-900 group-hover:text-stone-900 group-focus-visible:border-stone-900">
            <Info className="size-3.5" aria-hidden />
            How It Works
          </span>
        </button>
      </nav>

      <dialog
        ref={dialog}
        aria-labelledby="how-it-works-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close(); // click on backdrop
        }}
        className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-3xl border border-stone-200 bg-white p-0 text-stone-900 shadow-xl backdrop:bg-stone-900/40 backdrop:backdrop-blur-sm"
      >
        <div className="flex flex-col gap-6 p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-stone-400">Architecture</p>
              <h2 id="how-it-works-title" className="text-2xl font-extrabold tracking-tight">
                How Paradox Maker Works
              </h2>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close"
              className="rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-900"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>

          <aside
            data-testid="paradox-framing"
            className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm leading-relaxed text-stone-600"
          >
            <span className="font-semibold text-stone-800">Why &lsquo;Paradox&rsquo;?</span>{" "}
            <em>
              Here, &lsquo;Paradox&rsquo; refers to creative tension—deliberately colliding two semantically distant
              domains that seemingly don&rsquo;t belong together to spark non-obvious breakthroughs.
            </em>
          </aside>

          <ol className="flex flex-col gap-5">
            {STAGES.map((stage, i) => (
              <li key={stage.title} className="flex gap-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-stone-900 text-sm font-semibold text-white">
                  {i + 1}
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{stage.title}</h3>
                  <p className="text-sm leading-relaxed text-stone-600">{stage.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="border-t border-stone-100 pt-4 text-xs leading-relaxed text-stone-500">
            Built with Next.js, TypeScript, Tailwind CSS, and the Gemini API (gemini-4-hydrogen, gemini-embedding-001,
            Nano Banana). Prompts run server-side only.
          </p>
        </div>
      </dialog>
    </header>
  );
}
