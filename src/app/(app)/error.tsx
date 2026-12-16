"use client";

import { ErrorState } from "@/components/shell/error-state";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorState error={error} retry={retry} className="py-24" />;
}
