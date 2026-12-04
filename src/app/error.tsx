"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

/** Route error boundary: an unexpected rendering error shows a calm retry screen. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-bold text-stone-900">Something went wrong</h1>
      <p className="text-stone-500">Please try again. If it keeps happening, come back in a few minutes.</p>
      <button
        type="button"
        onClick={() => retry()}
        className="inline-flex min-h-11 items-center rounded-full bg-stone-900 px-5 text-sm font-medium text-white transition-colors hover:bg-stone-700"
      >
        Try again
      </button>
    </main>
  );
}
