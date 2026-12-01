const EXAMPLES = [
  {
    left: "Computing",
    right: "Philosophy",
    text: "Applies ontological and ethical reasoning directly to system architecture.",
  },
  {
    left: "Mobile Phone",
    right: "Cinema",
    text: "Combines pocket telecommunications with narrative filmmaking (similar to the pre-iPhone video leap).",
  },
  {
    left: "Agriculture",
    right: "Game Theory",
    text: "Models crop rotation and water sharing across neighboring farms as strategic equilibria.",
  },
];

/** Static "How It Works" examples shown before the first run. */
export function ExamplesShowcase() {
  return (
    <section aria-labelledby="examples-heading" className="flex flex-col gap-5">
      <h2 id="examples-heading" className="text-xs font-medium uppercase tracking-[0.2em] text-stone-400">
        How It Works — Examples
      </h2>
      <div className="grid gap-6 md:grid-cols-3">
        {EXAMPLES.map((ex, i) => (
          <article key={ex.left} className="flex flex-col gap-3 rounded-2xl border border-dashed border-stone-300 p-6">
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-stone-400">
              Example {i + 1}
            </span>
            <h3 className="font-serif text-2xl leading-tight text-stone-900">
              {ex.left} <span className="text-stone-400">+</span> {ex.right}
            </h3>
            <p className="text-sm leading-relaxed text-stone-600">{ex.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
