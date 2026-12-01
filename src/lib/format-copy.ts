import type { Paradox, VerifyResponse } from "./types";

export const SITE_URL = "https://paradoxmaker.gunukim.com";
export const COPY_ATTRIBUTION = `Generated via Paradox Maker — ${SITE_URL}`;

/** Search state as the card knows it: done, still loading, or failed. */
export type SearchForCopy = { state: "done"; value: VerifyResponse } | { state: "loading" | "idle" | "error" };

/** Plain-text version of one result card for the clipboard. */
export function formatParadoxForClipboard(idea: string, paradox: Paradox, search: SearchForCopy): string {
  const lines: string[] = [
    paradox.title,
    `${idea} + ${paradox.partnerDomain}`,
    "",
    `"${paradox.paradox_statement}"`,
    "",
    "Innovation Rationale:",
    paradox.explanation,
    "",
  ];

  if (paradox.match_status === "No Direct Match") {
    lines.push("Match Status: No Direct Match • Original Synthesis");
  } else {
    lines.push(`Match Status: ${paradox.match_status} — ${paradox.matched_reference ?? "unnamed reference"}`);
    if (paradox.match_reasoning) lines.push(paradox.match_reasoning);
  }
  lines.push("");

  if (search.state === "done" && search.value.status !== "unavailable") {
    lines.push(`Search Verification: ${search.value.summary}`);
    if (search.value.sources.length > 0) {
      lines.push("Sources:");
      for (const s of search.value.sources) lines.push(`- ${s.title} — ${s.url}`);
    } else {
      lines.push("Sources: none found");
    }
  } else if (search.state === "loading" || search.state === "idle") {
    lines.push("Search Verification: still running");
  } else {
    lines.push("Search Verification: unavailable");
  }

  lines.push("", "—", COPY_ATTRIBUTION);
  return lines.join("\n");
}

/** Copy text with the async Clipboard API, falling back to a hidden textarea. */
export async function copyText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Permission denied or insecure context: try the fallback below.
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(area);
  if (!ok) throw new Error("Copy failed");
}
