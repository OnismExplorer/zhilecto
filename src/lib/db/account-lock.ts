import "server-only";
import type { Tx } from "./sql";

/**
 * 对账号级配额串行检查和写入。PostgreSQL 必须显式锁行；SQLite 写事务已串行。
 * 首次登录可能尚无 profile，先幂等创建，避免锁不到行而失去保护。
 */
export async function lockAccount(tx: Tx) {
  await tx`INSERT INTO profiles (owner_id) VALUES (${tx.userId}) ON CONFLICT (owner_id) DO NOTHING`;
  await tx`SELECT owner_id FROM profiles WHERE ${tx.owner()}${tx.forUpdate()}`;
}
