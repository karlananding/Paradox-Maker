"use client";

import { CircleCheck, ExternalLink, Search, SearchX, Sparkles } from "lucide-react";
import type { ParadoxCombination, VerifyResponse } from "@/lib/types";

export type AsyncState<T> =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "done"; value: T }
  | { state: "error"; message: string };

interface Props {
  index: number;
  blank: string;
  combo: ParadoxCombination;
  image: AsyncState<string>;
}

export function ParadoxCard({ index, blank, combo, image }: Props) {
  return (
    <article
      data-testid="paradox-card"
      className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_0_rgba(0,0,0,0.03)]"
    >
      <ImageSlot image={image} alt={combo.imagePrompt} left={blank} right={combo.partnerDomain} />

      <div className="flex flex-1 flex-col gap-4 p-6">
        <header className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-stone-400">
            <span>No. {String(index + 1).padStart(2, "0")}</span>
            <span title="Similarity percentile of the partner domain (lower = more distant)">
              sim. p{Math.round(combo.similarityPercentile)}
            </span>
          </div>
          <h3 className="font-serif text-2xl leading-tight text-stone-900">{combo.title}</h3>
          <p className="text-xs text-stone-500">
            {blank} <span className="text-stone-300">×</span> {combo.partnerDomain}
          </p>
        </header>

        <p className="text-[15px] leading-relaxed text-stone-700">{combo.rationale}</p>

        <VerifyBlock verify={combo.verification} />
      </div>
    </article>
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

function VerifyBlock({ verify }: { verify: VerifyResponse }) {
  if (verify.status === "unavailable") {
    return (
      <div className="mt-auto flex flex-col gap-1 border-t border-stone-100 pt-4">
        <Badge tone="muted" icon={<Search className="size-3.5" aria-hidden />}>
          Search unavailable
        </Badge>
        <p className="text-xs text-stone-400">{verify.summary}</p>
      </div>
    );
  }

  const { status, summary, sources } = verify;
  return (
    <div className="mt-auto flex flex-col gap-2 border-t border-stone-100 pt-4">
      {status === "novel" ? (
        <Badge tone="novel" icon={<CircleCheck className="size-3.5" aria-hidden />}>
          Novel / No Direct Match
        </Badge>
      ) : (
        <Badge tone="similar" icon={<SearchX className="size-3.5" aria-hidden />}>
          Similar Concepts Found
        </Badge>
      )}
      {summary && <p className="text-xs leading-relaxed text-stone-500">{summary}</p>}
      {sources.length > 0 && (
        <details className="group text-xs">
          <summary className="cursor-pointer select-none text-stone-500 hover:text-stone-900">
            {sources.length} source{sources.length === 1 ? "" : "s"} from Google Search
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

function Badge({
  tone,
  icon,
  children,
}: {
  tone: "novel" | "similar" | "muted";
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  const tones = {
    novel: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    similar: "bg-amber-50 text-amber-800 ring-amber-200",
    muted: "bg-stone-50 text-stone-500 ring-stone-200",
  };
  return (
    <span
      data-testid="verify-badge"
      className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}
    >
      {icon}
      {children}
    </span>
  );
}
