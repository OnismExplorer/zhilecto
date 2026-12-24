import type { Metadata } from "next";
import { cookies } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { parseReading, READING_COOKIE } from "@/lib/reading";
import { requireUser } from "@/lib/auth/session";
import { ReadingSettings } from "@/features/settings/components/reading-settings";
import { SpeechSettings } from "@/features/settings/components/speech-settings";
import { ThemeSelect } from "@/features/settings/components/theme-select";
import { DockSetting } from "@/features/settings/components/dock-setting";
import { ResetTours } from "@/features/onboarding/components/reset-tours";

export const metadata: Metadata = { title: "外观与阅读" };

/** How the app looks and reads on this device (kept in cookies, not in the account). */
export default async function AppearanceSettingsPage() {
  await requireUser();
  const jar = await cookies();
  return (
    <div className="zl-masonry">
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="zl-section-title font-semibold">外观</h2>
        <p className="mt-1 mb-4 text-sm text-ink-3">默认浅色，适合白天和通勤阅读。仅对这台设备生效。</p>
        <ThemeSelect initial={parseTheme(jar.get(THEME_COOKIE)?.value)} />
      </section>
      {/* The dock is a phone's: the setting shows where the dock does. */}
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6 lg:hidden" id="dock">
        <h2 className="zl-section-title font-semibold">工具坞</h2>
        <p className="mt-1 mb-4 text-sm text-ink-3">仅对这台设备生效。</p>
        <DockSetting />
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" id="reading">
        <h2 className="zl-section-title font-semibold">阅读</h2>
        <p className="mt-1 mb-5 text-sm text-ink-3">调整题目、答案与知识正文的阅读方式。仅对这台设备生效。</p>
        <ReadingSettings initial={parseReading(jar.get(READING_COOKIE)?.value)} />
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" id="speech">
        <h2 className="zl-section-title font-semibold">朗读</h2>
        <p className="mt-1 mb-5 text-sm text-ink-3">题目、答案、知识正文和听题时用的声音，由浏览器和系统提供。仅对这台设备生效。</p>
        <SpeechSettings />
      </section>
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" id="guides">
        <h2 className="zl-section-title font-semibold">新手指引</h2>
        <p className="mt-1 mb-4 text-sm text-ink-3">第一次用到今日、日历、练习、积分商城、工具坞时，会有几步简短的指引。看过或跳过的不会再出现；可以在这里让它们重新出现（所有设备）。</p>
        <ResetTours />
      </section>
    </div>
  );
}
