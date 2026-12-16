/**
 * Private-account admin CLI (public sign-up is only possible through GitHub when enabled).
 *   npm run user -- create --email you@example.com --password '...' [--name 名字]
 *   npm run user -- reset-password --email you@example.com --password '...'
 *   npm run user -- list
 * Uses the schema-owner connection of the configured driver (DATABASE_ADMIN_URL or SQLITE_PATH).
 */
import { parseArgs } from "node:util";
import { hashPassword } from "../src/lib/auth/password";
import { closeDb, withAdmin } from "../src/lib/db/core";

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: { email: { type: "string" }, password: { type: "string" }, name: { type: "string" }, role: { type: "string" } },
  });
  if (command === "list") {
    const rows = await withAdmin(
      (tx) => tx`SELECT email, display_name, password_hash IS NOT NULL AS has_password, created_at, disabled_at,
        EXISTS(SELECT 1 FROM system_administrators a WHERE a.user_id=users.id) AS is_admin FROM users ORDER BY created_at`,
    );
    console.table(rows);
    return;
  }
  const email = values.email?.trim().toLowerCase();
  if (command === "set-role") {
    if (!email || !["admin", "user"].includes(values.role || "")) throw new Error("set-role requires --email and --role admin|user");
    await withAdmin(async (tx) => {
      const [user] = await tx<{ id: string }[]>`SELECT id FROM users WHERE lower(email)=${email} AND disabled_at IS NULL`;
      if (!user) throw new Error("user not found");
      if (values.role === "admin") await tx`INSERT INTO system_administrators(user_id) VALUES(${user.id}) ON CONFLICT(user_id) DO NOTHING`;
      else {
        // Lock the membership set before checking the final administrator.
        const admins = await tx<{ userId: string }[]>`SELECT user_id FROM system_administrators ORDER BY user_id${tx.forUpdate()}`;
        if (admins.length <= 1 && admins.some((a) => a.userId === user.id)) throw new Error("cannot remove the last administrator");
        await tx`DELETE FROM system_administrators WHERE user_id=${user.id}`;
      }
    });
    console.log(`role updated: ${email} (${values.role})`);
    return;
  }
  if (!email || !values.password) throw new Error("--email and --password are required");
  if (values.password.length < 8) throw new Error("password must be at least 8 characters");
  const hash = await hashPassword(values.password);
  if (command === "create") {
    if (values.role && !["admin", "user"].includes(values.role)) throw new Error("--role must be admin|user");
    const [user] = await withAdmin((tx) => tx<{ id: string }[]>`
      INSERT INTO users (email, password_hash, display_name) VALUES (${email}, ${hash}, ${values.name ?? null}) RETURNING id`);
    await withAdmin((tx) => tx`INSERT INTO profiles (owner_id) VALUES (${user.id})`, user.id);
    await withAdmin(async (tx) => {
      const admins = await tx`SELECT user_id FROM system_administrators`;
      if (!admins.length || values.role === "admin") await tx`INSERT INTO system_administrators(user_id) VALUES(${user.id}) ON CONFLICT(user_id) DO NOTHING`;
    });
    console.log(`created ${email} (${user.id})`);
  } else if (command === "reset-password") {
    await withAdmin(async (tx) => {
      const res = await tx`UPDATE users SET password_hash = ${hash} WHERE lower(email) = ${email}`;
      if (res.count === 0) throw new Error(`no user ${email}`);
      await tx`DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE lower(email) = ${email})`;
    });
    console.log(`password reset for ${email}; existing sessions signed out`);
  } else {
    throw new Error(`unknown command "${command ?? ""}" (use create | reset-password | set-role | list)`);
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
