/**
 * What the administration console can do, as permissions given to roles (shared with client
 * components). An account's permissions are the union of its roles'; 超级管理员 (the
 * system_administrators table) holds every permission and is the only one that can make other
 * super administrators or set official banks.
 *
 * Permissions are fixed in code (each guards code that checks it); roles are data, made and
 * changed in the console. Some permissions only make sense with another (managing accounts means
 * seeing them): `implies` adds those when a role is saved.
 */
export const PERMISSIONS = {
  "users.view": { label: "查看用户", group: "用户", description: "用户列表、详情、登录设备和登录记录" },
  "users.manage": { label: "管理用户", group: "用户", description: "新建账号、禁用与启用、强制下线、重置密码、关闭两步验证", implies: ["users.view"] },
  "users.delete": { label: "删除用户", group: "用户", description: "永久删除账号及其全部数据", implies: ["users.view"] },
  "roles.manage": { label: "管理角色", group: "用户", description: "新建、修改、删除角色，给用户分配角色（只能分配自己拥有的权限）", implies: ["users.view"] },
  "invites.manage": { label: "邀请", group: "站点", description: "生成与作废邀请链接" },
  "announcements.manage": { label: "公告", group: "站点", description: "发布、修改、删除公告" },
  "contributions.review": { label: "投稿审核", group: "站点", description: "收录或退回题库投稿" },
  "community.moderate": { label: "社区审核", group: "站点", description: "审核题解、处理举报、维护审核词库，开关题解区" },
  "ai.manage": { label: "AI 模型", group: "站点", description: "配置共享模型、审批使用申请；自己可以直接使用共享模型" },
  "settings.manage": { label: "站点设置", group: "站点", description: "部署模式（是否开放注册）和操作日志的保留时间" },
  "system.view": { label: "系统状态", group: "记录", description: "查看版本、数据库、定时任务与备份的状态；备份中断或失败时收到提醒邮件" },
  "audit.view": { label: "操作日志", group: "记录", description: "查看管理员的操作日志" },
  "errors.view": { label: "错误日志", group: "记录", description: "查看服务器错误；错误激增时收到提醒邮件" },
  "errors.clear": { label: "清空错误日志", group: "记录", description: "清空全部错误日志", implies: ["errors.view"] },
} as const satisfies Record<string, { label: string; group: string; description: string; implies?: readonly string[] }>;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS = ["用户", "站点", "记录"] as const;

export const isPermission = (v: unknown): v is Permission => typeof v === "string" && Object.hasOwn(PERMISSIONS, v);

/** The permissions with everything they imply, in catalog order. */
export function withImplied(list: Iterable<Permission>): Permission[] {
  const set = new Set<Permission>(list);
  for (const p of [...set]) for (const q of ((PERMISSIONS[p] as { implies?: readonly Permission[] }).implies ?? [])) set.add(q);
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}

/** What a console page needs; the overview needs only membership (any permission). */
export const PAGE_PERMISSION = {
  "/admin/users": "users.view",
  "/admin/roles": "roles.manage",
  "/admin/invites": "invites.manage",
  "/admin/announcements": "announcements.manage",
  "/admin/contributions": "contributions.review",
  "/admin/community": "community.moderate",
  "/admin/ai": "ai.manage",
  "/admin/settings": "settings.manage",
  "/admin/system": "system.view",
  "/admin/audit": "audit.view",
  "/admin/errors": "errors.view",
} as const satisfies Record<string, Permission>;

/** The access an account has to the console, as the pages and navigation see it. */
export type ConsoleAccess = { superAdmin: boolean; permissions: Permission[]; roles: string[] };
