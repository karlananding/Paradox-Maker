"use client";

import { creativityToTier } from "@/lib/creativity";

interface Props {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}

export function CreativitySlider({ value, onChange, disabled }: Props) {
  const tier = creativityToTier(value);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <label htmlFor="creativity" className="font-medium uppercase tracking-[0.14em] text-stone-500">
          Creativity
        </label>
        <span className="tabular-nums text-stone-700" data-testid="tier-label">
          <span className="font-semibold">{value}</span>: {tier.label} (Exclude Top {tier.excludeTopPercent}%)
        </span>
      </div>
      <input
        id="creativity"
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${value}: ${tier.label}, excludes top ${tier.excludeTopPercent}% closest domains`}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-stone-200 accent-stone-900 disabled:cursor-not-allowed"
      />
      <div className="flex justify-between text-[11px] text-stone-400">
        <span>Paradoxical</span>
        <span>Radical</span>
        <span>Extreme Collision</span>
      </div>
    </div>
  );
}
