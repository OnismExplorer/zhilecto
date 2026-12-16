import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <p className="text-sm font-medium tracking-widest text-ink-3">404</p>
      <h1 className="mt-3 text-2xl font-semibold">找不到这个页面</h1>
      <p className="mt-2 text-sm text-ink-3">内容可能已被删除，或者不属于当前账号。</p>
      <Link href="/today" className={buttonClass("primary", "md", "mt-8")}>
        回到今日
      </Link>
    </main>
  );
}
