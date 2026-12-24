import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { getProfile } from "@/features/practice/service";
import { SettingsForm } from "@/features/settings/components/settings-form";
import { ReminderSettings } from "@/features/engagement/components/reminder-settings";
import { SchedulerForm } from "@/features/settings/components/scheduler-form";
import { bothConfigs } from "@/lib/review/config";
import { vapidPublicKey } from "@/lib/push";
import { CalendarSettings } from "@/features/calendar/components/calendar-settings";
import { calendarSettings } from "@/features/calendar/service";
import { challengeTracks } from "@/features/challenges/service";
import { listSynonyms } from "@/features/search/synonyms";
import { SynonymSettings } from "@/features/search/components/synonym-settings";

export const metadata: Metadata = { title: "学习设置" };

/** How you study: daily goal and new questions, time zone, reminders, the review algorithm, search synonyms. */
export default async function StudySettingsPage() {
  const user = await requireUser();
  const [profile, reminders, synonyms, [calendar, hasChallenge]] = await Promise.all([
    withUser(user.id, (tx) => getProfile(tx, user.id)),
    withUser(user.id, async (tx) => {
      const [p] = await tx<{ reminderEnabled: boolean; reminderTime: string; winbackEnabled: boolean; groupDigestEnabled: boolean; challengeReminderEnabled: boolean }[]>`
        SELECT reminder_enabled, reminder_time, winback_enabled, group_digest_enabled, challenge_reminder_enabled FROM profiles WHERE ${tx.owner()}`;
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*) AS n FROM push_subscriptions WHERE ${tx.owner()}`;
      return { enabled: !!p?.reminderEnabled, time: p?.reminderTime ?? "20:00", winback: p ? !!p.winbackEnabled : true, groupDigest: p ? !!p.groupDigestEnabled : true, challengeReminder: p ? !!p.challengeReminderEnabled : true, devices: n };
    }),
    withUser(user.id, listSynonyms),
    withUser(user.id, async (tx) => [await calendarSettings(tx, user.id), (await challengeTracks(tx)).length > 0] as const),
  ]);
  return (
    // One column of sections; on wide screens two, packed like a masonry wall.
    <div className="zl-masonry">
      <SettingsForm timezone={profile.timezone} dailyNewLimit={profile.dailyNewLimit} dailyGoal={profile.dailyGoal} />
      <ReminderSettings {...reminders} publicKey={vapidPublicKey()} />
      <CalendarSettings initial={calendar} hasChallenge={hasChallenge} />
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="scheduler-heading">
        <h2 id="scheduler-heading" className="font-semibold">复习算法</h2>
        <p className="mt-1 mb-5 text-sm text-ink-3">决定每次自评后下一次复习的时间。两种算法都只依据你的自评，不代表“已掌握”。</p>
        <SchedulerForm kind={profile.scheduler} {...bothConfigs(profile.schedulerParams)} />
      </section>
      <SynonymSettings initial={synonyms} />
    </div>
  );
}
