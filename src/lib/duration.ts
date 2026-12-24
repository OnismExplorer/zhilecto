/** Duration formatting shared by server and client components. */
export const formatDuration = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

/** Human-readable duration for summaries ("12 分 30 秒"). */
export const describeDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分 ${s % 60} 秒`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
};

/** A typical duration, without seconds once they no longer matter ("18 分钟"). */
export const aboutDuration = (ms: number) => (ms < 600_000 ? describeDuration(ms) : ms < 3_600_000 ? `${Math.round(ms / 60_000)} 分钟` : describeDuration(Math.round(ms / 60_000) * 60_000));
