import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-stone-200">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-xs text-stone-500">
        <p>© 2026 Gunu Kim. All Rights Reserved.</p>
        <Link href="/terms" className="underline decoration-stone-300 underline-offset-2 hover:text-stone-900">
          Terms of Service
        </Link>
      </div>
    </footer>
  );
}
