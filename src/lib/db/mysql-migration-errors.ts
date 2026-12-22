/**
 * What to do when MySQL refuses a migration's trigger because binary logging is on (error 1419,
 * ER_BINLOG_CREATE_ROUTINE_NEED_SUPER). The fix belongs to whoever administers the database:
 * the app never changes server variables and its accounts stay least-privileged.
 */
export const ER_BINLOG_CREATE_ROUTINE_NEED_SUPER = 1419;

export type TriggerFailure = {
  migration: string;
  trigger: string;
  /** @@log_bin and @@log_bin_trust_function_creators as the server reported them, when readable. */
  logBin?: unknown;
  trustCreators?: unknown;
};

const onOff = (v: unknown) => (v === undefined || v === null ? "未知" : Number(v) === 1 || v === "ON" ? "ON" : "OFF");

/** A readable error for 1419; null for anything else (left as it was). */
export function explainTriggerFailure(err: unknown, at: TriggerFailure): Error | null {
  if ((err as { errno?: unknown } | null)?.errno !== ER_BINLOG_CREATE_ROUTINE_NEED_SUPER) return null;
  const message = [
    `MySQL 拒绝创建触发器 \`${at.trigger}\`（迁移 ${at.migration}）：错误 1419 ER_BINLOG_CREATE_ROUTINE_NEED_SUPER。`,
    `服务器开启了二进制日志（log_bin=${onOff(at.logBin)}），log_bin_trust_function_creators=${onOff(at.trustCreators)}；这时只有具备 SUPER 权限的账号才能创建触发器，迁移账号只有本库权限不够。`,
    "知拾的 MySQL 账号数据靠这些触发器拦截越权写入，不能跳过。请由数据库管理员二选一：",
    "  1. 用有权创建触发器的管理员账号对目标库执行一次迁移：DATABASE_ADMIN_URL=<管理员连接> npm run db:migrate。已建好的表和触发器会跳过，从这里续上；之后应用继续使用原来的最小权限账号。每次升级带有新触发器的迁移时同样处理。",
    "  2. 在数据库服务器（云数据库在控制台参数设置）把 log_bin_trust_function_creators 设为 ON，再用原迁移账号重新运行。",
    "应用不会自行修改全局参数，也不需要用 root 作为日常账号。详见 docs/DEPLOYMENT.md「MySQL 与二进制日志」。",
  ].join("\n");
  return Object.assign(new Error(message), { cause: err });
}
