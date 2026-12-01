import type { CreativityTier } from "./types";

/** Hard floor: the closest 10% of domains are always excluded. */
export const HARD_FLOOR_PERCENTILE = 90;

interface Anchor {
  creativity: number;
  min: number;
  max: number;
}

/** Slider anchors; values in between are linearly interpolated. */
const ANCHORS: readonly Anchor[] = [
  { creativity: 0, min: 65, max: 90 },
  { creativity: 50, min: 30, max: 60 },
  { creativity: 100, min: 0, max: 30 },
];

export function clampCreativity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Map the creativity slider (0–100) to an exclusion tier and sampling band. Safe for client code. */
export function creativityToTier(creativity: number): CreativityTier {
  const c = clampCreativity(creativity);
  let lo = ANCHORS[0];
  let hi = ANCHORS[ANCHORS.length - 1];
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    if (c >= ANCHORS[i].creativity && c <= ANCHORS[i + 1].creativity) {
      lo = ANCHORS[i];
      hi = ANCHORS[i + 1];
      break;
    }
  }
  const t = hi.creativity === lo.creativity ? 0 : (c - lo.creativity) / (hi.creativity - lo.creativity);
  const max = Math.min(HARD_FLOOR_PERCENTILE, round1(lerp(lo.max, hi.max, t)));
  const min = Math.max(0, round1(lerp(lo.min, hi.min, t)));
  const excludeTopPercent = round1(100 - max);
  const label = c < 25 ? "Paradoxical" : c < 75 ? "Radical" : "Extreme Collision";
  return { label, excludeTopPercent, band: { min, max } };
}
