import "server-only";
import { system, withUser } from "@/lib/db";
import { notify } from "@/features/notifications/service";
import { pushToDevices } from "@/features/engagement/reminders";
import { roundsBetween } from "./service";
import { MODE_LABEL, roundWhen } from "./stages";

const HOUR = 3600_000;

/**
 * 面试提醒: a day and an hour before each round, in the app and on the account's devices. Each is
 * claimed on the round first, so several app instances never send one twice; a round moved to
 * another time is reminded of again.
 */
export async function runInterviewReminders(now = new Date()): Promise<number> {
  const users = await system()<{ id: string }[]>`SELECT id FROM users WHERE disabled_at IS NULL ORDER BY id`;
  let sent = 0;
  for (const u of users) {
    const devices = await withUser(u.id, async (tx) => {
      const rounds = await roundsBetween(tx, now, new Date(now.getTime() + 24 * HOUR));
      if (!rounds.length) return null;
      const [p] = await tx<{ timezone: string }[]>`SELECT timezone FROM profiles WHERE ${tx.owner()}`;
      let n = 0;
      for (const r of rounds) {
        const stage = r.startsAt!.getTime() - now.getTime() <= HOUR ? 2 : 1;
        const claimed = await tx`UPDATE job_rounds SET reminded = ${stage} WHERE ${tx.owner()} AND id = ${r.id} AND reminded < ${stage}`;
        if (!claimed.count) continue;
        await notify(tx, u.id, {
          kind: "interview",
          title: `${stage === 2 ? "马上开始" : roundWhen(r.startsAt!, now, p.timezone)}：${r.company} ${r.name}`,
          body: [stage === 2 && roundWhen(r.startsAt!, now, p.timezone), MODE_LABEL[r.mode], r.place].filter(Boolean).join(" · "),
          href: `/jobs/${r.jobId}`,
        });
        n++;
      }
      sent += n;
      return n ? tx<{ id: string; endpoint: string }[]>`SELECT id, endpoint FROM push_subscriptions WHERE ${tx.owner()}` : null;
    });
    if (devices?.length) await pushToDevices(u.id, devices).catch((err) => console.error("interview reminder push failed", err));
  }
  return sent;
}
