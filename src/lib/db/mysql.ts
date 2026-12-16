import { createPool, type PoolConnection } from "mysql2/promise";
import { allowPublicKeyRetrieval } from "./mysql-options";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Driver, Role } from "./core";
import { compile, makeTx, toCamel, type CompiledParam, type Fragment } from "./sql";

const quoted = /'(?:''|\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\x60(?:\x60\x60|[^\x60])*\x60/g;
const identifier = /^[a-z_][a-z0-9_]*$/i;
const escapeIdentifier = (name: string) => {
  if (!identifier.test(name)) throw new Error("Invalid MySQL identifier");
  return "\x60" + name + "\x60";
};

function bind(sql: string, params: readonly CompiledParam[]) {
  const values: (string | number | boolean | Date | Buffer | null)[] = [];
  const text = sql.replace(new RegExp(quoted.source + "|\\$(\\d+)", "g"), (token, index?: string) => {
    if (!index) return token;
    const param = params[Number(index) - 1];
    if (!param) throw new Error("Invalid MySQL bind parameter");
    const value = param.value ?? null;
    if (param.json) values.push(JSON.stringify(value));
    else if (value instanceof Uint8Array) values.push(Buffer.from(value));
    else if (value instanceof Date || value === null || typeof value === "number" || typeof value === "string" || typeof value === "boolean") values.push(value);
    else if (typeof value === "bigint") values.push(String(value));
    else throw new Error("Unsupported MySQL bind parameter");
    return "?";
  });
  return { text, values };
}

function endOfGroup(sql: string, start: number): number {
  let depth = 1;
  const tokens = new RegExp(quoted.source + "|[()]", "g");
  tokens.lastIndex = start + 1;
  for (let token = tokens.exec(sql); token; token = tokens.exec(sql)) {
    if (token[0] === "(") depth++;
    if (token[0] === ")" && --depth === 0) return token.index;
  }
  throw new Error("Missing closing parenthesis in MySQL statement");
}

/** Lower the shared SQL constructs that have mechanical equivalents in both MySQL versions. */
function lowerReadSql(sql: string) {
  const filteredCount = /\b(count|min|max|sum)\s*\(([*\w.]+)\)\s*FILTER\s*(\()\s*WHERE\s+/gi;
  for (let match = filteredCount.exec(sql); match; match = filteredCount.exec(sql)) {
    const close = endOfGroup(sql, match.index + match[0].lastIndexOf("("));
    const expr = match[2] === "*" ? "1" : match[2];
    const count = match[1] + "(CASE WHEN " + sql.slice(filteredCount.lastIndex, close) + " THEN " + expr + " END)";
    sql = sql.slice(0, match.index) + count + sql.slice(close + 1);
    filteredCount.lastIndex = match.index + count.length;
  }
  return sql
    .replace(/([\w.]+)(?:\s+(ASC|DESC))?\s+NULLS\s+(FIRST|LAST)\b/gi,
      (_, column: string, direction: string | undefined, nulls: string) =>
        "(" + column + " IS NULL) " + (nulls.toUpperCase() === "LAST" ? "ASC" : "DESC") + ", " + column + " " + (direction ?? "ASC"))
    .replace(/\bstring_agg\(([\w.]+),\s*('[^']*')(?:\s+(ORDER BY (?:lower\([\w.]+\)|[\w.]+)))?\)/gi,
      (_, column: string, separator: string, order?: string) =>
        "GROUP_CONCAT(" + column + (order ? " " + order : "") + " SEPARATOR " + separator + ")")
    .replace(/\brandom\(\)/gi, "RAND()")
    .replace(/\bAS TEXT\)/gi, "AS CHAR)")
    .replace(/\bAS key\b/gi, "AS \x60key\x60");
}

const RETURNING = /\s+RETURNING\s+([\w.,\s]+)\s*$/i;
const TABLE = /^\s*(?:INSERT\s+INTO|UPDATE)\s+[\x60"]?([a-z_][a-z0-9_]*)[\x60"]?\s*/i;
const CONFLICT = /\s+ON CONFLICT\s*(?:\(((?:[^()]|\([^()]*\))*)\)\s*)?(?:WHERE\s+[\w.]+\s+IS NOT NULL\s+)?DO\s+(NOTHING|UPDATE SET\s+[\s\S]+)$/i;

function insertColumns(sql: string, start: number) {
  if (sql[start] !== "(") throw new Error("MySQL upserts require an explicit column list");
  return sql.slice(start + 1, endOfGroup(sql, start)).split(",").map((column) => column.trim().replaceAll("\x60", ""));
}

function rowResults(rows: RowDataPacket[], count = rows.length) {
  const derivedColumns = new Set(["email_folded", "name_folded", "open_owner_id", "current_question_id", "endpoint_hash"]);
  const result = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([name]) => !derivedColumns.has(name)).map(([name, value]) => [
    toCamel(name),
    typeof value === "number" && /^(?:is_|has_|was_|can_|archived$|starred$)/.test(name) && (value === 0 || value === 1) ? Boolean(value) : value,
  ])));
  return Object.defineProperty(result, "count", { value: count, enumerable: false });
}

export function mysqlDriver(role: Role): Driver {
  const env = role === "admin" ? "DATABASE_ADMIN_URL" : "DATABASE_URL";
  const uri = process.env[env];
  if (!uri) throw new Error(env + " is not set");
  if (!uri.startsWith("mysql://")) throw new Error(env + " must be a mysql:// URL");
  const pool = createPool({
    uri, timezone: "Z", charset: "UTF8MB4_BIN", decimalNumbers: true,
    allowPublicKeyRetrieval: allowPublicKeyRetrieval(uri),
    connectionLimit: role === "admin" ? 2 : Number(process.env.DATABASE_POOL_MAX ?? 10),
    flags: ["-FOUND_ROWS"], multipleStatements: false,
  });
  const indexes = new Map<string, Map<string, string[]>>();

  async function uniqueIndexes(connection: PoolConnection, table: string) {
    const cached = indexes.get(table);
    if (cached) return cached;
    const [keys] = await connection.query<(RowDataPacket & { Key_name: string; Column_name: string; Seq_in_index: number })[]>(
      "SHOW KEYS FROM " + table + " WHERE Non_unique = 0");
    const result = new Map<string, string[]>();
    for (const key of keys.sort((a, b) => a.Seq_in_index - b.Seq_in_index)) {
      const columns = result.get(key.Key_name) ?? [];
      columns.push(key.Column_name);
      result.set(key.Key_name, columns);
    }
    indexes.set(table, result);
    return result;
  }

  async function execute(connection: PoolConnection, sql: string, params: readonly CompiledParam[]) {
    const query = bind(sql, params);
    return connection.execute<RowDataPacket[] | ResultSetHeader>(query.text, query.values);
  }

  async function run(connection: PoolConnection, fragment: Fragment) {
    const { text, params } = compile(fragment, "mysql");
    let sql = lowerReadSql(text.trim());
    const returning = RETURNING.exec(sql);
    const dml = TABLE.exec(sql);
    if (returning) sql = sql.slice(0, returning.index).trimEnd();
    const conflict = CONFLICT.exec(sql);
    const ignore = conflict?.[2].toUpperCase() === "NOTHING";
    let insert: string | undefined;
    let targetKeys: Set<string> | undefined;
    if (conflict) {
      if (!dml) throw new Error("Unsupported MySQL upsert");
      const table = escapeIdentifier(dml[1]);
      const column = escapeIdentifier(insertColumns(sql, dml[0].length)[0]);
      const assignments = ignore
        ? column + " = " + table + "." + column
        : conflict[2].replace(/^UPDATE SET\s+/i, "").replace(/\bEXCLUDED\.([a-z_][a-z0-9_]*)\b/gi,
          (_, name: string) => "VALUES(" + escapeIdentifier(name) + ")");
      insert = sql.slice(0, conflict.index);
      sql = insert + " ON DUPLICATE KEY UPDATE " + assignments;
      if (conflict[1]) {
        const rows = await uniqueIndexes(connection, table);
        const columns = conflict[1].toLowerCase().replace(/\blower\((\w+)\)/g, "$1_folded").replace(/\s+/g, "");
        targetKeys = new Set([...rows].filter(([, key]) => key.join(",") === columns).map(([key]) => key));
        if (!targetKeys.size) throw new Error("Missing MySQL conflict target on " + dml[1]);
        // When another unique constraint exists, don't treat its violation as
        // a match for the explicit conflict target.
        if (targetKeys.size === rows.size) targetKeys = undefined;
      }
    }
    if (returning) {
      if (!dml) throw new Error("Unsupported MySQL RETURNING");
      await connection.execute("SET @zl_return_table = ?, @zl_return_keys = NULL", [dml[1]]);
    }
    try {
      const [output, columns] = await (targetKeys && insert
        ? execute(connection, insert, params).catch(async (error: { code?: string; sqlMessage?: string }) => {
          const index = /for key '([^']+)'$/.exec(error.sqlMessage ?? "")?.[1].split(".").at(-1);
          if (error.code !== "ER_DUP_ENTRY" || !index || !targetKeys.has(index)) throw error;
          if (ignore) return [[], []] as [RowDataPacket[], []];
          if (returning) await connection.query("SET @zl_return_keys = NULL");
          return execute(connection, sql, params);
        })
        : execute(connection, sql, params));
      if (Array.isArray(output)) {
        for (const column of columns ?? []) {
          if (column.columnType === 1 && column.columnLength === 1) {
            for (const row of output) if (row[column.name] != null) row[column.name] = Boolean(row[column.name]);
          }
        }
        return rowResults(output);
      }
      if (!returning || !dml || (ignore && output.affectedRows === 0)) return rowResults([], output.affectedRows);
      const [[capture]] = await connection.query<(RowDataPacket & { keys_json: string | null })[]>(
        "SELECT CAST(@zl_return_keys AS CHAR) AS keys_json");
      const tuples: (string | number)[][] = capture.keys_json ? JSON.parse(capture.keys_json) : [];
      if (!tuples.length) {
        if (output.affectedRows) throw new Error("MySQL migration is missing a RETURNING trigger");
        return rowResults([]);
      }
      const table = escapeIdentifier(dml[1]);
      const primary = (await uniqueIndexes(connection, table)).get("PRIMARY")?.map(escapeIdentifier);
      if (!primary?.length) throw new Error("MySQL RETURNING requires a primary key");
      const tuple = "(" + primary.map(() => "?").join(", ") + ")";
      const [rows] = await connection.execute<RowDataPacket[]>(
        "SELECT " + returning[1] + " FROM " + table + " WHERE (" + primary.join(", ") + ") IN (" + tuples.map(() => tuple).join(", ") + ")",
        tuples.flat());
      return rowResults(rows);
    } finally {
      if (returning) await connection.query("SET @zl_return_table = NULL, @zl_return_keys = NULL");
    }
  }

  return {
    dialect: "mysql",
    async transaction(userId, fn, opts) {
      const connection = await pool.getConnection();
      let pending: Promise<unknown> = Promise.resolve();
      try {
        await connection.query("SET time_zone = '+00:00', group_concat_max_len = 16384, sql_mode = CONCAT_WS(',', NULLIF(@@sql_mode, ''), 'PIPES_AS_CONCAT')");
        await connection.execute("SET @zl_owner = ?", [role === "admin" && !userId ? null : userId]);
        await connection.query("SET TRANSACTION ISOLATION LEVEL " + (opts?.isolation ? "REPEATABLE READ" : "READ COMMITTED"));
        await connection.query(opts?.readOnly ? "START TRANSACTION READ ONLY" : "START TRANSACTION");
        const tx = makeTx("mysql", new Date(), userId, (fragment) => {
          const result = pending.then(() => run(connection, fragment));
          pending = result.catch(() => {});
          return result;
        });
        const result = await fn(tx);
        await pending;
        await connection.commit();
        return result;
      } catch (error) {
        await pending;
        await connection.rollback().catch(() => { connection.destroy(); });
        throw error;
      } finally {
        try {
          await connection.query("SET @zl_owner = '', @zl_return_table = NULL, @zl_return_keys = NULL");
          connection.release();
        } catch {
          connection.destroy();
        }
      }
    },
    query() {
      return makeTx("mysql", new Date(), "", (fragment) => this.transaction("", (tx) => tx`${fragment}`));
    },
    close: () => pool.end(),
  };
}
