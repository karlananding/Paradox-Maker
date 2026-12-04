import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-stone-200">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-6 py-6 text-xs text-stone-500">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>© 2026 Paradox Maker by Gunu Kim. All rights reserved.</p>
          <Link
            href="/terms"
            className="inline-flex min-h-11 items-center underline decoration-stone-300 underline-offset-2 hover:text-stone-900"
          >
            Terms of Service
          </Link>
        </div>
        <p className="text-stone-400">AI-generated outputs are for brainstorming purposes only.</p>
        <p className="text-stone-400">
          Provided for portfolio/demonstration purposes with no legal warranty. Inputs are not stored.
        </p>
      </div>
    </footer>
  );
}
