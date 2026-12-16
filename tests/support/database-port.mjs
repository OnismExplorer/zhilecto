/** 为隔离容器指定测试端口，不改写已提交的测试配置，也不连接其他本地数据库。 */
/** @param {Record<string, string>} env @returns {Record<string, string>} */
export function testDatabasePort(env) {
  if (!process.env.TEST_DATABASE_PORT) return env;
  const port = Number(process.env.TEST_DATABASE_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid TEST_DATABASE_PORT");
  const result = { ...env };
  for (const key of ["DATABASE_URL", "DATABASE_ADMIN_URL", "BACKUP_DATABASE_URL"]) {
    if (!result[key]) continue;
    const url = new URL(result[key]);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("TEST_DATABASE_PORT requires a loopback database host");
    url.port = String(port);
    result[key] = url.toString();
  }
  return result;
}
