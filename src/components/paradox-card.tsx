"use client";

import { BookOpen, Check, Copy, ExternalLink, GitCompareArrows, Link2, Loader2, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyText, formatParadoxForClipboard } from "@/lib/format-copy";
import type { MatchStatus, Paradox, VerifyResponse } from "@/lib/types";

export type AsyncState<T> =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "done"; value: T }
  | { state: "error"; message: string };

interface Props {
  index: number;
  blank: string;
  paradox: Paradox;
  image: AsyncState<string>;
  search: AsyncState<VerifyResponse>;
}

export function ParadoxCard({ index, blank, paradox, image, search }: Props) {
  const matched = paradox.match_status !== "No Direct Match";
  return (
    <article
      data-testid="paradox-card"
      data-match-status={paradox.match_status}
      className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_0_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-5 py-3">
        <MatchBadge status={paradox.match_status} />
        <span className="shrink-0 whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.14em] text-stone-400">
          No. {String(index + 1).padStart(2, "0")}
        </span>
      </div>

      <ImageSlot image={image} alt={paradox.imagePrompt} left={blank} right={paradox.partnerDomain} />

      <div className="flex flex-1 flex-col gap-4 p-6">
        <header className="flex flex-col gap-2">
          <h3 className="font-serif text-2xl leading-tight text-stone-900">{paradox.title}</h3>
          <p className="flex items-center justify-between gap-2 text-xs text-stone-500">
            <span>
              {blank} <span className="text-stone-300">×</span> {paradox.partnerDomain}
            </span>
            <span title="Similarity percentile of the partner domain (lower = more distant)" className="text-stone-400">
              sim. p{Math.round(paradox.similarityPercentile)}
            </span>
          </p>
        </header>

        <blockquote className="border-l-2 border-stone-900 pl-4 font-serif text-lg leading-snug text-stone-900">
          {paradox.paradox_statement}
        </blockquote>

        <p className="text-[15px] leading-relaxed text-stone-700">{paradox.explanation}</p>

        {matched && paradox.matched_reference && (
          <MatchCallout
            status={paradox.match_status}
            reference={paradox.matched_reference}
            reasoning={paradox.match_reasoning}
          />
        )}

        <SearchBlock search={search} />

        <CopyButton getText={() => formatParadoxForClipboard(blank, paradox, search)} />
      </div>
    </article>
  );
}

function CopyButton({ getText }: { getText: () => string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onClick = async () => {
    try {
      await copyText(getText());
      setState("copied");
    } catch {
      setState("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="copy-idea"
      aria-live="polite"
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
        state === "copied"
          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
          : state === "failed"
            ? "border-red-200 bg-red-50 text-red-700"
            : "border-stone-200 text-stone-600 hover:border-stone-900 hover:text-stone-900"
      }`}
    >
      {state === "copied" ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {state === "copied" ? "Copied!" : state === "failed" ? "Copy failed" : "Copy Idea"}
    </button>
  );
}

const BADGES: Record<MatchStatus, { label: string; className: string; icon: React.ReactNode }> = {
  "Direct Match": {
    label: "Direct Match",
    className: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    icon: <Link2 className="size-3.5" aria-hidden />,
  },
  "Similar Match": {
    label: "Similar Match",
    className: "bg-indigo-50 text-indigo-800 ring-indigo-200",
    icon: <GitCompareArrows className="size-3.5" aria-hidden />,
  },
  "No Direct Match": {
    label: "No Direct Match • Original Synthesis",
    className: "bg-violet-50/60 text-slate-600 ring-violet-200/70",
    icon: <Sparkles className="size-3.5" aria-hidden />,
  },
};

function MatchBadge({ status }: { status: MatchStatus }) {
  const badge = BADGES[status];
  return (
    <span
      data-testid="match-badge"
      className={`inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset ${badge.className}`}
    >
      {badge.icon}
      {badge.label}
    </span>
  );
}

function MatchCallout({
  status,
  reference,
  reasoning,
}: {
  status: MatchStatus;
  reference: string;
  reasoning: string | null;
}) {
  const tone =
    status === "Direct Match"
      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
      : "border-indigo-200 bg-indigo-50/70 text-indigo-900";
  return (
    <aside data-testid="match-callout" className={`flex flex-col gap-1.5 rounded-xl border px-4 py-3 ${tone}`}>
      <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.14em] opacity-70">
        <BookOpen className="size-3.5" aria-hidden />
        Matched Reference
      </span>
      <span className="font-serif text-lg leading-tight">{reference}</span>
      {reasoning && <p className="text-sm leading-relaxed opacity-90">{reasoning}</p>}
    </aside>
  );
}

/**
 * Every card has a visual. While the image loads it shows a skeleton; if
 * generation fails, a typographic composition fills the slot instead of a blank.
 */
function ImageSlot({
  image,
  alt,
  left,
  right,
}: {
  image: AsyncState<string>;
  alt: string;
  left: string;
  right: string;
}) {
  return (
    <div data-testid="image-slot" className="relative aspect-square w-full border-b border-stone-100 bg-white">
      {image.state === "done" ? (
        // Data URL from the API; next/image adds nothing for inline base64.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image.value} alt={alt} className="h-full w-full object-cover" />
      ) : image.state === "error" ? (
        <div
          data-testid="image-fallback"
          title={`Visual unavailable: ${image.message}`}
          className="flex h-full flex-col items-center justify-center gap-3 bg-stone-50 px-8 text-center"
        >
          <span className="font-serif text-3xl leading-tight text-stone-800">{left}</span>
          <span className="text-2xl text-stone-300" aria-hidden>
            ×
          </span>
          <span className="font-serif text-3xl leading-tight text-stone-800">{right}</span>
          <span className="mt-2 text-[11px] uppercase tracking-[0.14em] text-stone-400">Visual unavailable</span>
        </div>
      ) : (
        <div className="flex h-full animate-pulse flex-col items-center justify-center gap-2 bg-stone-50 text-xs text-stone-400">
          <Sparkles className="size-5" aria-hidden />
          Sketching visual concept…
        </div>
      )}
    </div>
  );
}

/** Supporting evidence from Google Search grounding. Neutral: the match badge above is the verdict. */
function SearchBlock({ search }: { search: AsyncState<VerifyResponse> }) {
  const heading = (
    <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-stone-400">Existing work on Google</span>
  );
  if (search.state === "idle" || search.state === "loading") {
    return (
      <div className="mt-auto flex flex-col gap-1.5 border-t border-stone-100 pt-4">
        {heading}
        <span className="flex items-center gap-2 text-xs text-stone-400">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Searching…
        </span>
      </div>
    );
  }
  const unavailable = search.state === "error" || search.value.status === "unavailable";
  const summary = search.state === "error" ? "Search is unavailable right now." : search.value.summary;
  const sources = search.state === "done" ? search.value.sources : [];
  return (
    <div data-testid="search-block" className="mt-auto flex flex-col gap-1.5 border-t border-stone-100 pt-4">
      {heading}
      <p className={`text-xs leading-relaxed ${unavailable ? "text-stone-400" : "text-stone-500"}`}>{summary}</p>
      {sources.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer select-none text-stone-500 hover:text-stone-900">
            {sources.length} source{sources.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {sources.map((s) => (
              <li key={s.url}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-start gap-1 text-stone-700 underline decoration-stone-300 underline-offset-2 hover:decoration-stone-900"
                >
                  <span>{s.title}</span>
                  <ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
