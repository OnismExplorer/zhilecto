/**
 * What administrators did, as recorded in the audit log (labels shared with client components).
 * Each action is a kind of change — creating, changing or deleting something — and the log keeps
 * each kind for as long as the site's retention says (see audit.ts).
 */
export type AuditKind = "create" | "update" | "delete";

export const AUDIT_KINDS: Record<AuditKind, { label: string; description: string }> = {
  create: { label: "新建", description: "新建账号、创建邀请、发布公告、新建角色等" },
  update: { label: "修改", description: "禁用、重置密码、分配角色、修改设置、审核等" },
  delete: { label: "删除", description: "删除账号、作废邀请、删除公告与角色、清空错误日志等" },
};

const ACTIONS = {
  "user.create": ["新建账号", "create"],
  "user.disable": ["禁用账号", "update"],
  "user.enable": ["启用账号", "update"],
  "user.grant_admin": ["设为超级管理员", "update"],
  "user.revoke_admin": ["取消超级管理员", "update"],
  "user.roles": ["修改角色", "update"],
  "user.sign_out": ["强制下线", "update"],
  "user.reset_password": ["重置密码", "update"],
  "user.reset_2fa": ["关闭两步验证", "update"],
  "user.delete": ["删除账号", "delete"],
  "role.create": ["新建角色", "create"],
  "role.update": ["修改角色权限", "update"],
  "role.delete": ["删除角色", "delete"],
  "invite.create": ["创建邀请", "create"],
  "invite.revoke": ["作废邀请", "delete"],
  "announcement.create": ["发布公告", "create"],
  "announcement.update": ["修改公告", "update"],
  "announcement.delete": ["删除公告", "delete"],
  "announcement.unpublish": ["下线公告", "update"],
  "announcement.republish": ["重新上线公告", "update"],
  "deployment.mode": ["修改部署模式", "update"],
  "audit.retention": ["修改日志保留", "update"],
  "backup.alert": ["修改备份提醒", "update"],
  "ai.limits": ["修改 AI 限额", "update"],
  "ai.user_limits": ["修改用户 AI 限额", "update"],
  "maintenance.on": ["开启维护模式", "update"],
  "maintenance.message": ["修改维护说明", "update"],
  "maintenance.off": ["关闭维护模式", "update"],
  "contribution.approve": ["收录投稿", "update"],
  "contribution.reject": ["退回投稿", "update"],
  "solution.publish": ["公开题解", "update"],
  "solution.reject": ["下架题解", "update"],
  "solution.keep": ["维持公开题解", "update"],
  "moderation.terms_add": ["添加审核词", "create"],
  "moderation.term_remove": ["删除审核词", "delete"],
  "community.settings": ["修改题解区设置", "update"],
  "ai.review": ["审批 AI 申请", "update"],
  "errors.clear": ["清空错误日志", "delete"],
} as const satisfies Record<string, readonly [string, AuditKind]>;

export type AuditAction = keyof typeof ACTIONS;

export const AUDIT_ACTIONS = Object.fromEntries(Object.entries(ACTIONS).map(([k, [label]]) => [k, label])) as Record<AuditAction, string>;

export const auditKind = (action: AuditAction): AuditKind => ACTIONS[action][1];

/** The actions of one kind (for pruning the log by kind). */
export const actionsOf = (kind: AuditKind) => (Object.keys(ACTIONS) as AuditAction[]).filter((a) => ACTIONS[a][1] === kind);

export const isAuditAction = (v: unknown): v is AuditAction => typeof v === "string" && Object.hasOwn(ACTIONS, v);

/** The retention choices (days) offered for each kind, with their names. */
export const RETENTION_LABELS = [
  [30, "30 天"],
  [90, "90 天"],
  [180, "半年"],
  [365, "一年"],
  [730, "两年"],
  [1095, "三年"],
] as const;

export const retentionLabel = (days: number | null) => (days == null ? "永久保留" : (RETENTION_LABELS.find(([d]) => d === days)?.[1] ?? `${days} 天`));
