import type { Metadata, Viewport } from "next";
import { ConfirmProvider } from "@/components/ui/confirm";
import { EarlyInput } from "@/components/ui/early-input";
import { PointerEffects } from "@/components/ui/effects";
import { ToastProvider } from "@/components/ui/toast";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import { THEME_COOKIE, parseTheme, themeColors } from "@/lib/theme";
import { parseReading, READING_COOKIE, readingAttributes } from "@/lib/reading";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Display numerals only (scores, stats); not preloaded, Georgia stands in until it arrives.
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["SOFT", "opsz"], preload: false });

export const metadata: Metadata = {
  title: { default: "知拾 · Zhilecto", template: "%s · 知拾" },
  description: "拾起点滴，积累成知。个人面试题库与知识复习。",
  applicationName: "知拾",
  robots: { index: false, follow: false },
};

// The status bar follows the theme chosen on this device (the cookie), not only the system's.
export async function generateViewport(): Promise<Viewport> {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return { themeColor: themeColors(theme), width: "device-width", initialScale: 1, viewportFit: "cover" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // A per-device preference kept in a cookie, so the server renders the right theme (no flash).
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  const reading = readingAttributes(parseReading(jar.get(READING_COOKIE)?.value));
  return (
    <html lang="zh-CN" data-theme={theme} {...reading} className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full">
        <div className="zl-sunrays" aria-hidden="true" />
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
        <PointerEffects />
        <EarlyInput />
      </body>
    </html>
  );
}
