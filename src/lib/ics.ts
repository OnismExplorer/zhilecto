/** Writes iCalendar files (RFC 5545), the format calendar apps subscribe to. */
export type IcsEvent = {
  /** The same event keeps its id, so an app replaces it instead of adding another. */
  uid: string;
  title: string;
  description?: string;
  url?: string;
  /** A whole day ("2026-12-25"), or a start and a length. */
  at: { day: string } | { start: Date; minutes: number };
  /** Minutes before the start (of the day, for a whole-day event) to give a reminder; null: none. */
  alarm?: number | null;
};

const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n?|\n/g, "\\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/** Lines are at most 75 bytes long; a longer one goes on after a line break and a space. */
export function foldLine(line: string): string {
  const bytes = new TextEncoder();
  let out = "", size = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    if (size + n > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += ch;
    size += n;
  }
  return out;
}

export function calendarFile({ name, events, now, refreshHours }: { name: string; events: IcsEvent[]; now: Date; refreshHours: number }): string {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Zhilecto//Calendar//ZH", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${escape(name)}`, `REFRESH-INTERVAL;VALUE=DURATION:PT${refreshHours}H`, `X-PUBLISHED-TTL:PT${refreshHours}H`,
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${escape(e.uid)}`, `DTSTAMP:${utc(now)}`, `SUMMARY:${escape(e.title)}`);
    if ("day" in e.at) lines.push(`DTSTART;VALUE=DATE:${e.at.day.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${nextDay(e.at.day).replace(/-/g, "")}`);
    else lines.push(`DTSTART:${utc(e.at.start)}`, `DTEND:${utc(new Date(e.at.start.getTime() + e.at.minutes * 60_000))}`);
    // Never shows the owner as busy.
    lines.push("TRANSP:TRANSPARENT");
    if (e.description) lines.push(`DESCRIPTION:${escape(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    if (e.alarm != null) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(e.title)}`, `TRIGGER:${e.alarm ? "-" : ""}PT${e.alarm}M`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
