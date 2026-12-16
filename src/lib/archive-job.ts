import "server-only";
import { ActionFailure } from "@/lib/action";

declare global {
  var __zhilectoArchiveJob: symbol | undefined;
}

/** 每进程只接纳一个大备份任务；立即拒绝而非排队保留多个大请求体。 */
export function claimArchiveJob(): () => void {
  if (globalThis.__zhilectoArchiveJob) throw new ActionFailure("CONFLICT", "服务器正在处理备份，请稍后重试。");
  const lease = Symbol("archive-job");
  globalThis.__zhilectoArchiveJob = lease;
  return () => {
    if (globalThis.__zhilectoArchiveJob === lease) globalThis.__zhilectoArchiveJob = undefined;
  };
}
