"use client";

import { ErrorState } from "@/components/shell/error-state";

/** Pages outside the app shell (focus mode, practice, capture, shared cards): full screen, with a way home. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <ErrorState error={error} retry={retry} home />
    </main>
  );
}
