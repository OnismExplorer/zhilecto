import "server-only";
import { withSiteCounts, type Tx } from "@/lib/db";
import { localDateKey, localMidnight } from "@/lib/time";
import { shiftDay } from "@/features/engagement/streak";
import { listAudit, type AuditEntry } from "./audit";
import { requireAdminActor } from "./actor";
import { systemProblems } from "@/features/system/status";

/** The site at a glance, for administrators (counts only; nobody's content). */
export type Overview = {
  users: { total: number; disabled: number; admins: number; new7: number; new30: number; resets: number };
  active: { today: number; week: number; month: number };
  content: { questions: number; knowledge: number; banks: number };
  storageBytes: number;
  aiCalls30: number;
  sessions: number;
  pending: { contributions: number; aiRequests: number; problems: number };
  /** The last 14 days (site time): learners who reviewed, and new accounts. */
  series: { day: string; active: number; signups: number }[];
  recent: AuditEntry[];
};

/** Days are counted in the site's time zone (learners' own days are close enough for a chart). */
const SITE_TZ = "Asia/Shanghai";

const n = async (q: PromiseLike<{ n: number | null }[]>) => Number((await q)[0]?.n ?? 0);

async function storageBytes(tx: Tx) {
  // PostgreSQL keeps attachments behind forced row level security: measure the table instead.
  if (tx.dialect === "postgres") return n(tx<{ n: number }[]>`SELECT pg_total_relation_size('attachments') + pg_total_relation_size('user_avatars') AS n`);
  return (await n(tx<{ n: number }[]>`SELECT sum(byte_size) AS n FROM attachments`)) + (await n(tx<{ n: number }[]>`SELECT sum(byte_size) AS n FROM user_avatars`));
}

export async function siteOverview(adminId: string): Promise<Overview> {
  return withSiteCounts(async (tx) => {
    const actor = await requireAdminActor(tx, adminId);
    const today = localDateKey(tx.now, SITE_TZ);
    const ago = (days: number) => new Date(tx.now.getTime() - days * 86400_000);
    // Learners who rated a question (review_logs: activity_days is private to each account even
    // for the schema owner on PostgreSQL). Days start at local midnight in the site's time zone.
    const activeSince = (days: number) =>
      n(tx<{ n: number }[]>`SELECT count(DISTINCT owner_id) AS n FROM review_logs WHERE reviewed_at >= ${localMidnight(shiftDay(today, -(days - 1)), SITE_TZ)}`);
    const first = shiftDay(today, -13);
    const dayOf = tx.byDialect({
      postgres: "to_char(reviewed_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD')",
      sqlite: "strftime('%Y-%m-%d', reviewed_at, '+8 hours')",
      mysql: "DATE_FORMAT(DATE_ADD(reviewed_at, INTERVAL 8 HOUR), '%Y-%m-%d')",
    });
    const activeRows = await tx<{ day: string; n: number }[]>`
      SELECT ${dayOf} AS day, count(DISTINCT owner_id) AS n FROM review_logs
      WHERE reviewed_at >= ${localMidnight(first, SITE_TZ)} GROUP BY ${dayOf}`;
    const signupRows = await tx<{ createdAt: Date }[]>`SELECT created_at FROM users WHERE created_at >= ${ago(15)}`;
    const activeBy = new Map(activeRows.map((r) => [r.day, Number(r.n)]));
    const signupsBy = new Map<string, number>();
    for (const r of signupRows) {
      const day = localDateKey(new Date(r.createdAt), SITE_TZ);
      signupsBy.set(day, (signupsBy.get(day) ?? 0) + 1);
    }

    return {
      users: {
        total: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM users`),
        disabled: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM users WHERE disabled_at IS NOT NULL`),
        admins: await n(tx<{ n: number }[]>`
          SELECT count(*) AS n FROM users u WHERE u.disabled_at IS NULL AND (EXISTS (SELECT 1 FROM system_administrators a WHERE a.user_id = u.id)
            OR EXISTS (SELECT 1 FROM admin_user_roles ur WHERE ur.user_id = u.id))`),
        new7: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM users WHERE created_at >= ${ago(7)}`),
        new30: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM users WHERE created_at >= ${ago(30)}`),
        resets: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM users WHERE must_change_password = ${true}`),
      },
      active: { today: await activeSince(1), week: await activeSince(7), month: await activeSince(30) },
      content: {
        questions: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM questions WHERE archived_at IS NULL`),
        knowledge: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM knowledge_items WHERE archived_at IS NULL`),
        banks: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM banks`),
      },
      storageBytes: await storageBytes(tx),
      aiCalls30: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_usage WHERE created_at >= ${ago(30)}`),
      sessions: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM auth_sessions WHERE expires_at > ${tx.now} AND last_seen_at >= ${ago(30)}`),
      pending: {
        contributions: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM bank_contributions WHERE status = 'pending'`),
        aiRequests: await n(tx<{ n: number }[]>`SELECT count(*) AS n FROM ai_access_requests WHERE status = 'pending'`),
        problems: actor.permissions.has("system.view") ? (await systemProblems(tx)).length : 0,
      },
      series: Array.from({ length: 14 }, (_, i) => {
        const day = shiftDay(first, i);
        return { day, active: activeBy.get(day) ?? 0, signups: signupsBy.get(day) ?? 0 };
      }),
      // The latest changes only for those who may read the audit log.
      recent: actor.permissions.has("audit.view") ? (await listAudit(tx, { size: 8 })).rows : [],
    };
  });
}
