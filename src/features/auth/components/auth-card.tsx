import Image from "next/image";
import type { ReactNode } from "react";

/** The narrow, centred page used around sign-in for one task: set a password, reset it, confirm an address. */
export function AuthCard({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-12 sm:px-8">
      <div className="w-full max-w-[380px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Image src="/brand/zhilecto-logo.png" alt="知拾" width={96} height={118} priority className="mb-6 h-auto w-[64px]" />
          <h1 className="text-title font-semibold tracking-tight">{title}</h1>
          {lead && <p className="mt-2 text-body text-ink-3">{lead}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}
