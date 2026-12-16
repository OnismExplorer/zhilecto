/**
 * A small SQL fragment builder shared by the PostgreSQL and SQLite drivers.
 *
 * Queries are written as tagged templates (`tx\`SELECT … WHERE id = ${id}\``). Interpolated values
 * always become bind parameters; only fragments built by this module are inlined as SQL. The same
 * fragment compiles to `$1, $2 …` for PostgreSQL and `?` for SQLite, and the helpers below cover
 * the few places where the two dialects differ.
 */

export type Dialect = "postgres" | "sqlite" | "mysql";

type Chunk =
  | { t: "raw"; sql: string }
  | { t: "param"; value: unknown }
  | { t: "json"; value: unknown }
  | { t: "dialect"; sql: Record<Dialect, string> }
  | { t: "frag"; frag: Fragment };

export class Fragment {
  constructor(readonly chunks: readonly Chunk[]) {}
}

export type CompiledParam = { value: unknown; json?: boolean };

export function compile(fragment: Fragment, dialect: Dialect): { text: string; params: CompiledParam[] } {
  const params: CompiledParam[] = [];
  let text = "";
  const walk = (f: Fragment) => {
    for (const c of f.chunks) {
      switch (c.t) {
        case "raw":
          text += c.sql;
          break;
        case "dialect":
          text += c.sql[dialect];
          break;
        case "frag":
          walk(c.frag);
          break;
        case "param":
        case "json": {
          params.push({ value: c.value, json: c.t === "json" });
          // MySQL lowers numbered parameters to positional binds after rewriting a statement.
          const marker = dialect === "sqlite" ? "?" : `$${params.length}`;
          text += c.t === "json" && dialect === "postgres" ? `${marker}::jsonb` : marker;
          break;
        }
      }
    }
  };
  walk(fragment);
  return { text, params };
}

/** Builds a fragment from a template: fragments are inlined, everything else is a parameter. */
export function fragment(strings: readonly string[], values: readonly unknown[]): Fragment {
  const chunks: Chunk[] = [];
  strings.forEach((s, i) => {
    if (s) chunks.push({ t: "raw", sql: s });
    if (i < values.length) {
      const v = values[i];
      chunks.push(v instanceof Fragment ? { t: "frag", frag: v } : { t: "param", value: v });
    }
  });
  return new Fragment(chunks);
}

export const raw = (s: string) => new Fragment([{ t: "raw", sql: s }]);
const EMPTY = new Fragment([]);

export function join(parts: readonly Fragment[], separator: string): Fragment {
  if (!parts.length) return EMPTY;
  const chunks: Chunk[] = [];
  parts.forEach((p, i) => {
    if (i) chunks.push({ t: "raw", sql: separator });
    chunks.push({ t: "frag", frag: p });
  });
  return new Fragment(chunks);
}

export const toSnake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
export const toCamel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

const IDENT = /^[a-z_][a-z0-9_]*$/;

/** Dialect-aware helpers available on every transaction handle. */
export const helpers = {
  raw,
  join,
  /** `(…)` list for `IN`; an empty list matches nothing. */
  in(values: readonly unknown[]): Fragment {
    if (!values.length) return raw("(NULL)");
    return fragment(["(", ...Array(values.length - 1).fill(", "), ")"], values);
  },
  /** `(col_a, col_b) VALUES (…), (…)` from camelCase row objects that share the same keys. */
  values(rows: readonly Record<string, unknown>[]): Fragment {
    if (!rows.length) throw new Error("values() needs at least one row");
    const keys = Object.keys(rows[0]);
    const cols = keys.map((k) => {
      const c = toSnake(k);
      if (!IDENT.test(c)) throw new Error(`invalid column ${k}`);
      return c;
    });
    const tuples = rows.map((r) => fragment(["(", ...Array(keys.length - 1).fill(", "), ")"], keys.map((k) => r[k])));
    return new Fragment([{ t: "raw", sql: `(${cols.join(", ")}) VALUES ` }, { t: "frag", frag: join(tuples, ", ") }]);
  },
  /** A JSON document parameter (jsonb on PostgreSQL, text on SQLite). */
  json(value: unknown): Fragment {
    return new Fragment([{ t: "json", value: value ?? null }]);
  },
  ident(name: string): Fragment {
    if (!IDENT.test(name)) throw new Error(`invalid identifier ${name}`);
    return helpers.byDialect({ postgres: `"${name}"`, sqlite: `"${name}"`, mysql: `\`${name}\`` });
  },
  byDialect(sql: Record<Dialect, string>): Fragment {
    return new Fragment([{ t: "dialect", sql }]);
  },
  /** Case-insensitive substring match on a trusted column expression. */
  contains(column: string, q: string): Fragment {
    const p = likePattern(q);
    return new Fragment([
      { t: "dialect", sql: { postgres: `${column} ILIKE `, sqlite: `${column} LIKE `, mysql: `LOWER(${column}) LIKE LOWER(` } },
      { t: "param", value: p },
      { t: "dialect", sql: { postgres: "", sqlite: " ESCAPE '\\'", mysql: ")" } },
    ]);
  },
  /** Row lock (PostgreSQL). SQLite transactions are serialized, so it compiles to nothing. */
  forUpdate(of?: string): Fragment {
    if (of && !IDENT.test(of)) throw new Error(`invalid alias ${of}`);
    return helpers.byDialect({ postgres: of ? ` FOR UPDATE OF ${of}` : " FOR UPDATE", sqlite: "", mysql: " FOR UPDATE" });
  },
  forShare(): Fragment {
    return helpers.byDialect({ postgres: " FOR SHARE", sqlite: "", mysql: " LOCK IN SHARE MODE" });
  },
};

/** Escapes LIKE wildcards with backslash (the escape character used by both dialects here). */
export function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Result<T> = T & { count: number };

/** A fragment that runs when awaited. */
export class Query<T> extends Fragment implements PromiseLike<Result<T>> {
  #run: () => Promise<Result<T>>;
  #promise?: Promise<Result<T>>;
  constructor(chunks: readonly Chunk[], run: (q: Fragment) => Promise<unknown>) {
    super(chunks);
    this.#run = () => run(this) as Promise<Result<T>>;
  }
  then<A = Result<T>, B = never>(
    onfulfilled?: ((value: Result<T>) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    this.#promise ??= this.#run();
    return this.#promise.then(onfulfilled, onrejected);
  }
}

export type Helpers = typeof helpers;

export interface Tx extends Helpers {
  <T extends readonly object[] = Row[]>(strings: TemplateStringsArray, ...values: unknown[]): Query<T>;
  readonly dialect: Dialect;
  /** Transaction timestamp: use instead of now() so both dialects agree on "now". */
  readonly now: Date;
  /** The signed-in user this transaction is scoped to ("" for system transactions). */
  readonly userId: string;
  /** `alias.owner_id = <current user>`: explicit ownership filter (RLS is a second layer on PostgreSQL). */
  owner(alias?: string): Fragment;
}

export function makeTx(dialect: Dialect, now: Date, userId: string, exec: (q: Fragment) => Promise<unknown>): Tx {
  const tx = ((strings: TemplateStringsArray, ...values: unknown[]) =>
    new Query(fragment(strings, values).chunks, exec)) as Tx;
  Object.assign(tx, helpers, {
    dialect,
    now,
    userId,
    owner(alias?: string) {
      if (!userId) throw new Error("owner() requires a user transaction");
      if (alias && !IDENT.test(alias)) throw new Error(`invalid alias ${alias}`);
      return fragment([`${alias ? `${alias}.` : ""}owner_id = `, ""], [userId]);
    },
  });
  return tx;
}
