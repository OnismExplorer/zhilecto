/*
 * 知拾 JavaScript runner (Web Worker). Runs one coding answer against one input as Node would, then
 * reports once; the page replaces the worker after every run, so nothing one case leaves behind
 * (globals, patched prototypes, timers) reaches the next.
 *
 * What it reproduces of Node: `require` of the usual modules, process, Buffer, readline and
 * process.stdin, console (its formatting follows Node's util.inspect), and the event loop: a
 * program ends when no timer, immediate or input is left, and a throw or an unhandled rejection in
 * a callback ends it with an error, wherever it happens. TypeScript and ES modules arrive compiled
 * to CommonJS.
 *
 * Isolation: the code runs on the learner's own device. This file is served with a Content
 * Security Policy of its own (next.config.ts) that lets it load nothing at all, and the network and
 * storage interfaces are removed before any answer runs.
 */
(() => {
  "use strict";
  const REMOVED = ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "importScripts", "Worker", "SharedWorker", "indexedDB", "caches", "cookieStore", "BroadcastChannel", "FileReaderSync", "Notification", "close"];
  const post = self.postMessage.bind(self);
  const channel = new MessageChannel();
  const nativeSetTimeout = self.setTimeout.bind(self);
  // The interfaces live on the prototypes too: removed from the whole chain.
  for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const name of [...REMOVED, "postMessage"]) {
      try {
        if (o === self || Object.hasOwn(o, name)) Object.defineProperty(o, name, { value: undefined, configurable: false, writable: false });
      } catch {
        /* not removable here */
      }
    }
  }
  try {
    Object.defineProperty(Object.getPrototypeOf(navigator), "storage", { value: undefined });
    Object.defineProperty(Object.getPrototypeOf(navigator), "serviceWorker", { value: undefined });
  } catch {
    /* not present */
  }

  const OUTPUT_LIMIT = 64 * 1024;

  // --- util.inspect -----------------------------------------------------------------------------

  const PLAIN = 0, ARRAY = 2;
  const tagOf = (v) => Object.prototype.toString.call(v).slice(8, -1);
  const plural = (n) => (n > 1 ? "s" : "");
  /** Columns a string takes on a terminal (East Asian characters take two). */
  const width = (s) => {
    let n = 0;
    for (const c of s) n += /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u.test(c) ? 2 : /\p{M}|\u200b/u.test(c) ? 0 : 1;
    return n;
  };
  function quote(s) {
    const q = !s.includes("'") ? "'" : !s.includes('"') ? '"' : !s.includes("`") && !s.includes("${") ? "`" : "'";
    const names = { "\b": "\\b", "\t": "\\t", "\n": "\\n", "\f": "\\f", "\r": "\\r", "\\": "\\\\" };
    return q + s.replace(/[\x00-\x1f\x7f-\x9f\\']/g, (c) => (c === "'" ? (q === "'" ? "\\'" : c) : (names[c] ?? `\\x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`))) + q;
  }
  const number = (n) => (Object.is(n, -0) ? "-0" : String(n));
  function primitive(ctx, v) {
    if (typeof v === "string") {
      let tail = "";
      if (v.length > 10000) {
        const rest = v.length - 10000;
        v = v.slice(0, 10000);
        tail = `... ${rest} more character${plural(rest)}`;
      }
      if (v.length > 16 && v.length > ctx.breakLength - ctx.indent - 4 && v.includes("\n")) return v.split(/(?<=\n)/).map(quote).join(` +\n${" ".repeat(ctx.indent + 2)}`) + tail;
      return quote(v) + tail;
    }
    if (typeof v === "number") return number(v);
    if (typeof v === "bigint") return `${v}n`;
    return typeof v === "symbol" ? Symbol.prototype.toString.call(v) : String(v);
  }
  function constructorName(v) {
    for (let o = v; o; o = Object.getPrototypeOf(o)) {
      const d = Object.getOwnPropertyDescriptor(o, "constructor");
      if (d && typeof d.value === "function" && d.value.name !== "" && v instanceof d.value) return String(d.value.name);
    }
    return null;
  }
  function prefix(constructor, tag, fallback, size = "") {
    if (constructor === null) return tag !== "" && fallback !== tag ? `[${fallback}${size}: null prototype] [${tag}] ` : `[${fallback}${size}: null prototype] `;
    return tag !== "" && constructor !== tag ? `${constructor}${size} [${tag}] ` : `${constructor}${size} `;
  }
  function functionBase(v, constructor, tag) {
    const source = Function.prototype.toString.call(v);
    if (/^class\b[^(]*\{/.test(source)) {
      let base = `class ${(Object.hasOwn(v, "name") && v.name) || "(anonymous)"}`;
      if (constructor !== "Function" && constructor !== null) base += ` [${constructor}]`;
      if (tag !== "" && constructor !== tag) base += ` [${tag}]`;
      const parent = constructor === null ? null : Object.getPrototypeOf(v).name;
      return `[${base}${constructor === null ? " extends [null prototype]" : parent ? ` extends ${parent}` : ""}]`;
    }
    const own = tagOf(v);
    const type = own === "GeneratorFunction" || own === "AsyncFunction" || own === "AsyncGeneratorFunction" ? own : "Function";
    let base = `[${type}${constructor === null ? " (null prototype)" : ""}${v.name === "" ? " (anonymous)" : `: ${String(v.name)}`}]`;
    if (constructor !== type && constructor !== null) base += ` ${constructor}`;
    if (tag !== "" && constructor !== tag) base += ` [${tag}]`;
    return base;
  }
  /**
   * What a printed promise shows. Its state cannot be read synchronously in a browser, so the
   * output holds a mark that is filled in when the run ends: a promise already settled when it was
   * printed runs its reaction before the sentinel queued right after it.
   */
  const NativePromise = Promise, then = Promise.prototype.then;
  const promiseStates = [];
  const MARK = /\0P(\d+)\0/g;
  function promiseState(p, show) {
    const at = promiseStates.push("<pending>") - 1;
    let late = false;
    const note = (text) => (v) => void (late || (promiseStates[at] = text + show(v)));
    then.call(p, note(""), note("<rejected> "));
    then.call(NativePromise.resolve(), () => void (late = true));
    return `\0P${at}\0`;
  }
  const fillPromises = (text) => {
    for (let i = 0; i < 3 && MARK.test(text); i++) text = text.replace(MARK, (_, at) => promiseStates[at]);
    return text;
  };

  function formatValue(ctx, v, depth) {
    if ((typeof v !== "object" && typeof v !== "function") || v === null) return primitive(ctx, v);
    const custom = v[INSPECT];
    if (typeof custom === "function" && custom !== inspect) {
      const shown = custom.call(v, ctx.depth - depth, { depth: ctx.depth - depth }, inspect);
      if (shown !== v) return typeof shown === "object" ? formatValue(ctx, shown, depth) : String(shown).replaceAll("\n", `\n${" ".repeat(ctx.indent)}`);
    }
    if (ctx.seen.includes(v)) {
      if (!ctx.circular.has(v)) ctx.circular.set(v, ctx.circular.size + 1);
      return `[Circular *${ctx.circular.get(v)}]`;
    }
    return formatObject(ctx, v, depth);
  }

  function formatObject(ctx, v, depth) {
    const constructor = constructorName(v);
    let tag = v[Symbol.toStringTag];
    if (typeof tag !== "string" || (tag !== "" && Object.prototype.propertyIsEnumerable.call(v, Symbol.toStringTag))) tag = "";
    let keys = [...Object.keys(v), ...Object.getOwnPropertySymbols(v).filter((s) => Object.prototype.propertyIsEnumerable.call(v, s))];
    const kind = tagOf(v);
    let base = "", braces = ["{", "}"], extras = PLAIN, entries = () => [];
    const typed = ArrayBuffer.isView(v) && !(v instanceof DataView);
    if (Array.isArray(v)) {
      const start = constructor !== "Array" || tag !== "" ? prefix(constructor, tag, "Array", `(${v.length})`) : "";
      keys = keys.filter((k) => typeof k === "symbol" || !/^(0|[1-9]\d*)$/.test(k));
      braces = [`${start}[`, "]"];
      if (!v.length && !keys.length) return `${braces[0]}]`;
      extras = ARRAY;
      entries = arrayEntries;
    } else if (typed) {
      keys = keys.filter((k) => typeof k === "symbol" || !/^\d+$/.test(k));
      braces = [`${prefix(constructor, tag, "TypedArray", `(${v.length})`)}[`, "]"];
      if (!v.length && !keys.length) return `${braces[0]}]`;
      extras = ARRAY;
      entries = arrayEntries;
    } else if (v instanceof Set) {
      const start = prefix(constructor, tag, "Set", `(${v.size})`);
      if (!v.size && !keys.length) return `${start}{}`;
      braces[0] = `${start}{`;
      entries = (c, x, d) => collection(c, [...x], (e) => formatValue(c, e, d));
    } else if (v instanceof Map) {
      const start = prefix(constructor, tag, "Map", `(${v.size})`);
      if (!v.size && !keys.length) return `${start}{}`;
      braces[0] = `${start}{`;
      entries = (c, x, d) => collection(c, [...x], ([k, e]) => `${formatValue(c, k, d)} => ${formatValue(c, e, d)}`);
    } else if (typeof v === "function") {
      base = functionBase(v, constructor, tag);
      if (!keys.length) return base;
    } else if (kind === "Arguments" && constructor === "Object") {
      braces[0] = "[Arguments] {";
    } else if (constructor === "Object") {
      if (tag !== "") braces[0] = `${prefix(constructor, tag, "Object")}{`;
      if (!keys.length) return `${braces[0]}}`;
    } else if (v instanceof RegExp) {
      base = RegExp.prototype.toString.call(v);
      if (constructor !== "RegExp") base = prefix(constructor, tag, "RegExp") + base;
      if (!keys.length || depth > ctx.depth) return base;
    } else if (v instanceof Date) {
      base = Number.isNaN(Date.prototype.getTime.call(v)) ? "Invalid Date" : Date.prototype.toISOString.call(v);
      if (constructor !== "Date") base = prefix(constructor, tag, "Date") + base;
      if (!keys.length) return base;
    } else if (v instanceof Error) {
      // Name and message only: Node adds a stack of file paths, which mean nothing here.
      base = Error.prototype.toString.call(v);
      keys = keys.filter((k) => k !== "name" && k !== "message" && k !== "stack");
      if (Object.hasOwn(v, "cause") && !keys.includes("cause")) keys.push("cause");
      if (v instanceof AggregateError && !keys.includes("errors")) keys.push("errors");
      if (!keys.length) return base;
    } else if (v instanceof ArrayBuffer) {
      braces[0] = `${prefix(constructor, tag, "ArrayBuffer")}{`;
      const bytes = new Uint8Array(v);
      const hex = Array.from(bytes.slice(0, 50), (b) => b.toString(16).padStart(2, "0")).join(" ");
      entries = () => [`[Uint8Contents]: <${hex}${bytes.length > 50 ? ` ... ${bytes.length - 50} more byte${plural(bytes.length - 50)}` : ""}>`, `[byteLength]: ${bytes.length}`];
    } else if (v instanceof Promise) {
      braces[0] = `${prefix(constructor, tag, "Promise")}{`;
      entries = (c, x) => [promiseState(x, (value) => inspect(value, { depth: 1 }))];
    } else if (v instanceof WeakSet || v instanceof WeakMap) {
      braces[0] = `${prefix(constructor, tag, "WeakSet")}{`;
      entries = () => ["<items unknown>"];
    } else if (["Number", "String", "Boolean", "Symbol", "BigInt"].includes(kind) && typeof v.valueOf() !== "object") {
      if (kind === "String") keys = keys.filter((k) => typeof k === "symbol" || !/^\d+$/.test(k));
      base = `[${kind}${kind !== constructor ? (constructor === null ? " (null prototype)" : ` (${constructor})`) : ""}: ${primitive({ ...ctx, breakLength: Infinity }, v.valueOf())}]`;
      if (!keys.length) return base;
    } else {
      const start = constructor === null || tag !== "" || constructor !== "Object" ? prefix(constructor, tag, "Object") : "";
      if (!keys.length) return `${start}{}`;
      braces[0] = `${start}{`;
    }
    if (depth > ctx.depth) {
      const name = prefix(constructor, tag, Array.isArray(v) ? "Array" : "Object").slice(0, -1);
      return constructor === null ? name : `[${name}]`;
    }
    const inner = depth + 1;
    ctx.seen.push(v);
    ctx.current = inner;
    let output = entries(ctx, v, inner);
    for (const k of keys) output.push(property(ctx, v, inner, k, extras));
    if (ctx.circular.has(v)) base = base === "" ? `<ref *${ctx.circular.get(v)}>` : `<ref *${ctx.circular.get(v)}> ${base}`;
    ctx.seen.pop();
    // One line when it is short and at most three levels deep, otherwise one entry per line; long arrays in columns.
    const count = output.length;
    if (extras === ARRAY && count > 6) output = columns(ctx, output, v);
    const start = output.length + ctx.indent + braces[0].length + base.length + 10;
    if (ctx.current - inner < 3 && count === output.length) {
      let total = output.length + start;
      if (total + output.length <= ctx.breakLength) {
        for (const o of output) total += o.length;
        const line = output.join(", ");
        if (total <= ctx.breakLength && (base === "" || !base.includes("\n")) && !line.includes("\n")) return `${base ? `${base} ` : ""}${braces[0]} ${line} ${braces[1]}`;
      }
    }
    const pad = `\n${" ".repeat(ctx.indent)}`;
    return `${base ? `${base} ` : ""}${braces[0]}${pad}  ${output.join(`,${pad}  `)}${pad}${braces[1]}`;
  }

  function collection(ctx, items, show) {
    ctx.indent += 2;
    const shown = items.slice(0, ctx.maxArray).map(show);
    ctx.indent -= 2;
    const rest = items.length - shown.length;
    if (rest > 0) shown.push(`... ${rest} more item${plural(rest)}`);
    return shown;
  }

  function arrayEntries(ctx, v, depth) {
    const out = [];
    let i = 0;
    for (; i < v.length && out.length < ctx.maxArray; i++) {
      if (Object.hasOwn(v, i)) {
        out.push(ArrayBuffer.isView(v) ? primitive(ctx, v[i]) : property(ctx, v, depth, String(i), ARRAY));
        continue;
      }
      let end = i;
      while (end < v.length && !Object.hasOwn(v, end)) end++;
      out.push(`<${end - i} empty item${plural(end - i)}>`);
      i = end - 1;
    }
    const rest = v.length - i;
    if (rest > 0) out.push(`... ${rest} more item${plural(rest)}`);
    return out;
  }

  function property(ctx, v, depth, key, type) {
    const d = Object.getOwnPropertyDescriptor(v, key) ?? { value: v[key], enumerable: true };
    let shown;
    if (d.get || d.set) shown = d.get ? (d.set ? "[Getter/Setter]" : "[Getter]") : "[Setter]";
    else {
      ctx.indent += 2;
      shown = formatValue(ctx, d.value, depth);
      ctx.indent -= 2;
    }
    if (type === ARRAY && typeof key === "string" && /^\d+$/.test(key)) return shown;
    const name = typeof key === "symbol" ? `[${Symbol.prototype.toString.call(key)}]` : key === "__proto__" ? "['__proto__']" : d.enumerable === false ? `[${key}]` : /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key) ? key : quote(key);
    return `${name}: ${shown}`;
  }

  function columns(ctx, output, value) {
    const more = ctx.maxArray < output.length;
    const n = more ? output.length - 1 : output.length;
    const lens = [];
    let total = 0, longest = 0;
    for (let i = 0; i < n; i++) {
      lens[i] = width(output[i]);
      total += lens[i] + 2;
      longest = Math.max(longest, lens[i]);
    }
    const actual = longest + 2;
    if (!(actual * 3 + ctx.indent < ctx.breakLength && (total / actual > 5 || longest <= 6))) return output;
    const biased = Math.max(actual - 3 - Math.sqrt(actual - total / output.length), 1);
    const cols = Math.min(Math.round(Math.sqrt(2.5 * biased * n) / biased), Math.floor((ctx.breakLength - ctx.indent) / actual), 12, 15);
    if (cols <= 1) return output;
    const widths = [];
    for (let i = 0; i < cols; i++) {
      let w = 0;
      for (let j = i; j < n; j += cols) w = Math.max(w, lens[j]);
      widths.push(w + 2);
    }
    const right = Array.from({ length: output.length }, (_, i) => value[i]).every((x) => typeof x === "number" || typeof x === "bigint");
    const rows = [];
    for (let i = 0; i < n; i += cols) {
      const max = Math.min(i + cols, n);
      let row = "";
      for (let j = i; j < max - 1; j++) {
        const cell = `${output[j]}, `, w = widths[j - i] + output[j].length - lens[j];
        row += right ? cell.padStart(w) : cell.padEnd(w);
      }
      const j = max - 1;
      row += right ? output[j].padStart(widths[j - i] + output[j].length - lens[j] - 2) : output[j];
      rows.push(row);
    }
    if (more) rows.push(output[n]);
    return rows;
  }

  const INSPECT = Symbol.for("nodejs.util.inspect.custom");
  function inspect(v, options = {}) {
    if (typeof options !== "object" || options === null) options = {};
    const ctx = { depth: options.depth === null ? Infinity : (options.depth ?? 2), breakLength: options.breakLength ?? 80, maxArray: options.maxArrayLength === null ? Infinity : (options.maxArrayLength ?? 100), indent: 0, seen: [], circular: new Map(), current: 0 };
    return formatValue(ctx, v, 0);
  }
  inspect.custom = INSPECT;

  /** Whether an object's string form is the language's own (so %s inspects it). */
  const plainToString = (v) => {
    for (let o = v; o; o = Object.getPrototypeOf(o)) {
      if (!Object.hasOwn(o, "toString") && !Object.hasOwn(o, Symbol.toPrimitive)) continue;
      const maker = o === v ? null : Object.getOwnPropertyDescriptor(o, "constructor")?.value;
      return typeof maker === "function" && Function.prototype.toString.call(maker).includes("[native code]");
    }
    return true;
  };
  function format(...args) {
    const [first] = args;
    let used = 0, out = "";
    if (typeof first === "string") {
      if (args.length === 1) return first;
      used = 1;
      out = first.replace(/%([sdifjoOc%])/g, (whole, f) => {
        if (f === "%") return "%";
        if (used >= args.length) return whole;
        const a = args[used++];
        switch (f) {
          case "s":
            if (typeof a === "number") return number(a);
            if (typeof a === "bigint") return `${a}n`;
            return typeof a !== "object" || a === null || !plainToString(a) ? String(a) : inspect(a, { depth: 0 });
          case "d":
            return typeof a === "bigint" ? `${a}n` : typeof a === "symbol" ? "NaN" : number(Number(a));
          case "i":
            return typeof a === "bigint" ? `${a}n` : typeof a === "symbol" ? "NaN" : number(parseInt(a, 10));
          case "f":
            return typeof a === "symbol" ? "NaN" : number(parseFloat(a));
          case "j":
            try {
              return JSON.stringify(a);
            } catch {
              return "[Circular]";
            }
          case "c":
            return "";
          default:
            return inspect(a, f === "o" ? { depth: 4 } : {});
        }
      });
    }
    for (; used < args.length; used++) out += (used ? " " : "") + (typeof args[used] === "string" ? args[used] : inspect(args[used]));
    return out;
  }

  // --- the program's world ----------------------------------------------------------------------

  class Exit extends Error {}

  class EventEmitter {
    #events = new Map();
    on(name, fn) {
      if (typeof fn !== "function") throw new TypeError(`The "listener" argument must be of type function. Received ${fn === null ? "null" : typeof fn}`);
      if (this.#events.has("newListener") && name !== "newListener") this.emit("newListener", name, fn.listener ?? fn);
      this.#events.set(name, [...(this.#events.get(name) ?? []), fn]);
      return this;
    }
    once(name, fn) {
      const wrapper = (...a) => {
        this.off(name, wrapper);
        return fn.apply(this, a);
      };
      wrapper.listener = fn;
      return this.on(name, wrapper);
    }
    prependListener(name, fn) {
      this.#events.set(name, [fn, ...(this.#events.get(name) ?? [])]);
      return this;
    }
    off(name, fn) {
      const list = this.#events.get(name) ?? [];
      const at = list.findLastIndex((f) => f === fn || f.listener === fn);
      if (at >= 0) {
        const left = list.filter((_, i) => i !== at);
        if (left.length) this.#events.set(name, left);
        else this.#events.delete(name);
      }
      return this;
    }
    removeAllListeners(name) {
      if (name === undefined) this.#events.clear();
      else this.#events.delete(name);
      return this;
    }
    emit(name, ...args) {
      const list = this.#events.get(name);
      if (!list) {
        if (name === "error") throw args[0] instanceof Error ? args[0] : new Error(`Unhandled error. (${inspect(args[0])})`);
        return false;
      }
      for (const fn of list) fn.apply(this, args);
      return true;
    }
    listeners(name) {
      return (this.#events.get(name) ?? []).map((f) => f.listener ?? f);
    }
    listenerCount(name) {
      return this.#events.get(name)?.length ?? 0;
    }
    eventNames() {
      return [...this.#events.keys()];
    }
    setMaxListeners() {
      return this;
    }
    static once(emitter, name) {
      return new Promise((resolve, reject) => {
        emitter.once(name, (...a) => resolve(a));
        if (name !== "error") emitter.once("error", reject);
      });
    }
  }
  EventEmitter.prototype.addListener = EventEmitter.prototype.on;
  EventEmitter.prototype.removeListener = EventEmitter.prototype.off;
  EventEmitter.EventEmitter = EventEmitter;
  EventEmitter.default = EventEmitter;

  /** The part of Node's Buffer that programs reading input use. */
  class Buffer extends Uint8Array {
    static from(v, encoding = "utf8") {
      if (typeof v !== "string") return v instanceof ArrayBuffer ? new Buffer(v) : new Buffer(Array.isArray(v) || ArrayBuffer.isView(v) ? v : (v?.data ?? []));
      switch (String(encoding).toLowerCase()) {
        case "hex":
          return new Buffer((v.match(/[0-9a-f]{2}/gi) ?? []).map((h) => parseInt(h, 16)));
        case "base64":
        case "base64url":
          return new Buffer(Array.from(atob(v.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "")), (c) => c.charCodeAt(0)));
        case "latin1":
        case "binary":
        case "ascii":
          return new Buffer(Array.from(v, (c) => c.charCodeAt(0) & 255));
        default:
          return new Buffer(new TextEncoder().encode(v));
      }
    }
    static alloc(size, fill = 0) {
      const b = new Buffer(size);
      return fill ? b.fill(typeof fill === "string" ? fill.charCodeAt(0) : fill) : b;
    }
    static allocUnsafe(size) {
      return new Buffer(size);
    }
    static concat(list, length = list.reduce((n, b) => n + b.length, 0)) {
      const out = new Buffer(length);
      let at = 0;
      for (const b of list) {
        out.set(b.subarray(0, Math.max(0, length - at)), Math.min(at, length));
        at += b.length;
      }
      return out;
    }
    static isBuffer(v) {
      return v instanceof Buffer;
    }
    static byteLength(v) {
      return typeof v === "string" ? new TextEncoder().encode(v).length : v.byteLength;
    }
    static compare(a, b) {
      for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
      return Math.sign(a.length - b.length);
    }
    toString(encoding = "utf8", start = 0, end = this.length) {
      const part = this.subarray(start, end);
      switch (String(encoding).toLowerCase()) {
        case "hex":
          return Array.from(part, (b) => b.toString(16).padStart(2, "0")).join("");
        case "base64":
          return btoa(Array.from(part, (b) => String.fromCharCode(b)).join(""));
        case "latin1":
        case "binary":
        case "ascii":
          return Array.from(part, (b) => String.fromCharCode(b)).join("");
        default:
          return new TextDecoder().decode(part);
      }
    }
    slice(start, end) {
      return this.subarray(start, end);
    }
    equals(other) {
      return Buffer.compare(this, other) === 0;
    }
    write(text, at = 0) {
      const bytes = new TextEncoder().encode(text).subarray(0, this.length - at);
      this.set(bytes, at);
      return bytes.length;
    }
    toJSON() {
      return { type: "Buffer", data: Array.from(this) };
    }
    [INSPECT]() {
      const hex = Array.from(this.subarray(0, 50), (b) => b.toString(16).padStart(2, "0")).join(" ");
      return `<Buffer${hex ? ` ${hex}` : ""}${this.length > 50 ? ` ... ${this.length - 50} more byte${plural(this.length - 50)}` : ""}>`;
    }
  }

  function deepEqual(a, b, strict = true) {
    if (Object.is(a, b) || (!strict && a == b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    if (a instanceof RegExp && b instanceof RegExp) return String(a) === String(b);
    if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && deepEqual(v, b.get(k), strict));
    if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((v) => b.has(v) || [...b].some((w) => deepEqual(v, w, strict)));
    const ka = Object.keys(a), kb = Object.keys(b);
    return Array.isArray(a) === Array.isArray(b) && a.length === b.length && ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k], strict));
  }

  class AssertionError extends Error {
    constructor({ message, actual, expected, operator }) {
      super(message);
      this.name = "AssertionError";
      this.code = "ERR_ASSERTION";
      Object.assign(this, { actual, expected, operator });
    }
  }
  function makeAssert() {
    const check = (ok, message, text, details) => {
      if (ok) return;
      if (message instanceof Error) throw message;
      throw new AssertionError({ message: message ?? text(), ...details });
    };
    const pair = (operator, test, text) => (actual, expected, message) => check(test(actual, expected), message, () => text(inspect(actual), inspect(expected)), { actual, expected, operator });
    const assert = (v, message) => check(v, message, () => "The expression evaluated to a falsy value", { actual: v, expected: true, operator: "==" });
    Object.assign(assert, {
      ok: assert,
      equal: pair("==", (a, b) => a == b || (a !== a && b !== b), (a, b) => `${a} == ${b}`),
      notEqual: pair("!=", (a, b) => a != b, (a, b) => `${a} != ${b}`),
      strictEqual: pair("strictEqual", Object.is, (a, b) => `Expected values to be strictly equal:\n\n${a} !== ${b}\n`),
      notStrictEqual: pair("notStrictEqual", (a, b) => !Object.is(a, b), (a) => `Expected "actual" to be strictly unequal to: ${a}`),
      deepEqual: pair("deepEqual", (a, b) => deepEqual(a, b, false), (a, b) => `Expected values to be loosely deep-equal:\n\n${a}\n\nshould loosely deep-equal\n\n${b}`),
      deepStrictEqual: pair("deepStrictEqual", (a, b) => deepEqual(a, b), (a, b) => `Expected values to be strictly deep-equal:\n${a}\n\nshould equal\n\n${b}`),
      notDeepStrictEqual: pair("notDeepStrictEqual", (a, b) => !deepEqual(a, b), (a) => `Expected "actual" not to be strictly deep-equal to: ${a}`),
      fail: (message = "Failed") => check(false, message, () => message, { operator: "fail" }),
      throws(fn, expected, message) {
        try {
          fn();
        } catch (e) {
          if (typeof expected === "function" && expected.prototype !== undefined && !(e instanceof expected)) throw e;
          if (expected instanceof RegExp && !expected.test(String(e))) throw e;
          return;
        }
        check(false, typeof expected === "string" ? expected : message, () => "Missing expected exception.", { operator: "throws" });
      },
      async rejects(p, _expected, message) {
        try {
          await (typeof p === "function" ? p() : p);
        } catch {
          return;
        }
        check(false, message, () => "Missing expected rejection.", { operator: "rejects" });
      },
      AssertionError,
    });
    assert.strict = assert;
    return assert;
  }

  function start({ id, code, stdin = "", esm = false, lines: ownLines = 0 }) {
    const t0 = performance.now();
    let stdout = "", stderr = "", done = false;
    const process = Object.assign(new EventEmitter(), {});

    /** Reports the run, once; the page then throws this worker away. */
    function finish(error = null) {
      if (done) return;
      done = true;
      post({ id, stdout: fillPromises(stdout), stderr: fillPromises(stderr.slice(0, 4000)), error, timeMs: Math.round(performance.now() - t0) });
    }
    /** Ends the program as process.exit does: 'exit' listeners, then the report. */
    let exiting = false;
    function quit(exitCode) {
      if (done || exiting) return;
      exiting = true;
      if (exitCode !== undefined) process.exitCode = exitCode;
      try {
        process.emit("exit", process.exitCode ?? 0);
      } catch (e) {
        if (!(e instanceof Exit)) return finish({ kind: "RE", message: describe(e) });
      }
      const c = Number(process.exitCode ?? 0);
      finish(c ? { kind: "RE", message: `进程以退出码 ${c} 结束` } : null);
    }
    /** An error nobody caught ends the program. */
    function crash(e) {
      if (done || e instanceof Exit) return;
      if (process.listenerCount("uncaughtException")) {
        try {
          process.emit("uncaughtException", e, "uncaughtException");
          return;
        } catch (again) {
          e = again;
        }
      }
      finish({ kind: "RE", message: describe(e) });
    }
    /** "TypeError: … （第 3 行）": the line in the learner's own code (the function wrapper adds two lines). */
    function describe(e) {
      if (!(e instanceof Error)) return `Uncaught ${typeof e === "string" ? quote(e) : inspect(e)}`;
      const text = `${Error.prototype.toString.call(e)}${e.message.startsWith("Maximum call stack") || e.message === "too much recursion" ? "（递归太深，检查终止条件）" : ""}`;
      const stack = String(e.stack || "");
      const found = [...stack.matchAll(/main\.js:(\d+)(?::\d+)?/g)].map((m) => m[1]);
      // Safari's stack names no file or line for code made with Function ("main@"); the error itself has the line it was made on.
      if (!found.length && typeof e.line === "number" && stack.split("\n").find((f) => !f.endsWith("@[native code]"))?.endsWith("@")) found.push(e.line);
      for (const n of found) {
        const line = Number(n) - 2;
        if (line > 0 && line <= (ownLines || code.split("\n").length)) return `${text}（第 ${line} 行）`;
      }
      return text;
    }
    const write = (s) => {
      if (done) return;
      stdout += s;
      if (stdout.length > OUTPUT_LIMIT) {
        finish({ kind: "OLE", message: "输出超过 64 KiB" });
        throw new Exit("output limit");
      }
    };

    // Timers and the event loop: timers, then input, then immediates, with process.nextTick and
    // promise callbacks between any two of them.
    const timers = new Map();
    const immediates = [];
    const ticks = [];
    let seq = 0, firstTurn = true;
    const sourceTasks = [];
    class Timeout {
      constructor(fn, ms, args, repeat) {
        if (typeof fn !== "function") throw new TypeError(`The "callback" argument must be of type function. Received ${inspect(fn)}`);
        ms = Number(ms);
        this.delay = !(ms >= 1 && ms <= 2147483647) ? 1 : Math.trunc(ms);
        Object.defineProperty(this, "job", { value: { fn, args, repeat, at: performance.now() + this.delay, seq: ++seq, ref: true, id: seq } });
        timers.set(this.job.id, this);
      }
      ref() {
        this.job.ref = true;
        return this;
      }
      unref() {
        this.job.ref = false;
        return this;
      }
      hasRef() {
        return this.job.ref;
      }
      refresh() {
        this.job.at = performance.now() + this.delay;
        return this;
      }
      close() {
        timers.delete(this.job.id);
        return this;
      }
      [Symbol.toPrimitive]() {
        return this.job.id;
      }
    }
    const setTimeoutShim = (fn, ms, ...args) => new Timeout(fn, ms, args, false);
    const setIntervalShim = (fn, ms, ...args) => new Timeout(fn, ms, args, true);
    const clear = (t) => {
      if (t === undefined || t === null) return;
      if (t instanceof Timeout) timers.delete(t.job.id);
      else timers.delete(Number(t));
    };
    const setImmediateShim = (fn, ...args) => {
      const job = { fn, args };
      immediates.push(job);
      return job;
    };
    const clearImmediateShim = (job) => {
      const at = immediates.indexOf(job);
      if (at >= 0) immediates.splice(at, 1);
    };
    const promiseTimers = {
      setTimeout: (ms, value) => new Promise((r) => setTimeoutShim(r, ms, value)),
      setImmediate: (value) => new Promise((r) => setImmediateShim(r, value)),
      scheduler: { wait: (ms) => new Promise((r) => setTimeoutShim(r, ms)) },
      async *setInterval(ms, value) {
        for (;;) {
          await promiseTimers.setTimeout(ms);
          yield value;
        }
      },
    };
    const PROMISIFY = Symbol.for("nodejs.util.promisify.custom");
    setTimeoutShim[PROMISIFY] = promiseTimers.setTimeout;
    setImmediateShim[PROMISIFY] = promiseTimers.setImmediate;

    /** Runs a callback of the event loop; what it throws ends the program. */
    const guarded = (fn, args = []) => {
      if (done) return;
      try {
        fn(...args);
      } catch (e) {
        crash(e);
      }
    };
    const runTicks = () => {
      while (ticks.length && !done) {
        const [fn, args] = ticks.shift();
        guarded(fn, args);
      }
    };
    /** Resolves in a new task, once every promise callback queued so far has run. */
    let resume = null;
    channel.port1.onmessage = () => resume?.();
    const macrotask = () =>
      new NativePromise((r) => {
        resume = r;
        channel.port2.postMessage(0);
      });
    const settle = async () => {
      do {
        runTicks();
        await macrotask();
      } while (ticks.length && !done);
    };

    /** The browser announces an unhandled rejection in a task of its own, a little after Node would. */
    const rejections = () => new NativePromise((r) => void nativeSetTimeout(r, 0)).then(macrotask);

    async function eventLoop(bodySettled) {
      await settle();
      await rejections();
      while (!done) {
        const now = Math.max(performance.now(), firstTurn ? t0Loop + 1 : 0);
        firstTurn = false;
        const due = [...timers.values()].filter((t) => t.job.at <= now).sort((a, b) => a.job.at - b.job.at || a.job.seq - b.job.seq);
        for (const t of due) {
          if (!timers.has(t.job.id) || done) continue;
          if (t.job.repeat) t.job.at = performance.now() + t.delay;
          else timers.delete(t.job.id);
          guarded(t.job.fn, t.job.args);
          await settle();
        }
        // Input: one step (a chunk or a line) at a time.
        const source = sourceTasks.find((s) => s.ready());
        if (source) {
          guarded(source.step);
          await settle();
        }
        for (const job of immediates.splice(0)) {
          guarded(job.fn, job.args);
          await settle();
        }
        if (done) return;
        if (immediates.length || ticks.length || sourceTasks.some((s) => s.ready())) continue;
        const waiting = [...timers.values()].filter((t) => t.job.ref);
        if (!waiting.length) {
          // Nothing left to wait for: the program is over, even if a promise never settles.
          if (process.listenerCount("beforeExit")) {
            guarded(() => process.emit("beforeExit", process.exitCode ?? 0));
            await settle();
            if (immediates.length || [...timers.values()].some((t) => t.job.ref)) continue;
          }
          await rejections();
          if (done) return;
          if (!bodySettled()) return finish({ kind: "RE", message: "程序结束时还有 await 在等待一个一直没有完成的 Promise" });
          return quit();
        }
        const next = Math.min(...waiting.map((t) => t.job.at)) - performance.now();
        if (next > 0) await new NativePromise((r) => void nativeSetTimeout(r, next));
      }
    }

    // Standard input: a stream of one chunk, and readline on top of it.
    const input = { text: stdin, taken: false, encoding: null };
    const take = () => {
      input.taken = true;
      const text = input.text;
      input.text = "";
      return text;
    };
    const chunk = (text) => (input.encoding ? text : Buffer.from(text));
    const stdinStream = Object.assign(new EventEmitter(), {
      fd: 0,
      isTTY: undefined,
      readable: true,
      setEncoding(encoding) {
        input.encoding = encoding ?? "utf8";
        return stdinStream;
      },
      resume() {
        stream.flowing = true;
        return stdinStream;
      },
      pause() {
        stream.flowing = false;
        return stdinStream;
      },
      ref: () => stdinStream,
      unref: () => stdinStream,
      read() {
        const text = take();
        return text ? chunk(text) : null;
      },
      pipe(target) {
        stdinStream.on("data", (c) => target.write?.(c));
        return target;
      },
      async *[Symbol.asyncIterator]() {
        const text = take();
        stream.ended = true;
        if (text) yield chunk(text);
      },
    });
    const stream = {
      flowing: true,
      ended: false,
      readableSent: false,
      ready: () => !stream.ended && !readers.length && ((stream.flowing && stdinStream.listenerCount("data") + stdinStream.listenerCount("end") > 0) || stdinStream.listenerCount("readable") > 0),
      step() {
        if (stdinStream.listenerCount("readable") && !stream.readableSent) {
          stream.readableSent = true;
          return void stdinStream.emit("readable");
        }
        if (input.text && stdinStream.listenerCount("data")) return void stdinStream.emit("data", chunk(take()));
        stream.ended = true;
        if (stdinStream.listenerCount("readable")) stdinStream.emit("readable");
        stdinStream.emit("end");
        stdinStream.emit("close");
      },
    };
    sourceTasks.push(stream);
    const readers = [];
    class Interface extends EventEmitter {
      constructor() {
        super();
        this.closed = false;
        this.waiting = [];
        this.lines = null;
        this.terminal = false;
        const task = { ready: () => !this.closed && (this.waiting.length > 0 || this.listenerCount("line") > 0 || this.listenerCount("close") > 0), step: () => this.advance() };
        readers.push(this);
        sourceTasks.push(task);
      }
      load() {
        if (this.lines) return;
        const text = take();
        this.lines = text.split(/\r\n|\n|\r/);
        if (this.lines[this.lines.length - 1] === "") this.lines.pop();
      }
      advance() {
        this.load();
        if (!this.lines.length) return this.close();
        // All lines at once, as Node hands out one chunk of input, unless a question waits for one.
        if (this.waiting.length) return this.waiting.shift()(this.lines.shift());
        while (this.lines.length && !done) {
          if (this.waiting.length) this.waiting.shift()(this.lines.shift());
          else if (this.listenerCount("line")) this.emit("line", this.lines.shift());
          else break;
        }
        if (this.lines.length && !this.waiting.length && !this.listenerCount("line")) this.lines = [];
      }
      question(query, options, cb = options) {
        if (this.output?.write) this.output.write(String(query));
        this.waiting.push(cb);
      }
      setPrompt(p) {
        this.promptText = String(p);
      }
      getPrompt() {
        return this.promptText ?? "> ";
      }
      prompt() {
        if (this.output?.write) this.output.write(this.getPrompt());
      }
      write() {}
      pause() {
        return this;
      }
      resume() {
        return this;
      }
      close() {
        if (this.closed) return;
        this.closed = true;
        readers.splice(readers.indexOf(this), 1);
        this.emit("close");
      }
      [Symbol.asyncIterator]() {
        this.load();
        const lines = this.lines;
        const next = () => {
          if (lines.length) return Promise.resolve({ value: lines.shift(), done: false });
          this.close();
          return Promise.resolve({ value: undefined, done: true });
        };
        return {
          next,
          return: () => {
            this.close();
            return Promise.resolve({ value: undefined, done: true });
          },
          [Symbol.asyncIterator]() {
            return this;
          },
        };
      }
    }
    const createInterface = (...a) => {
      const options = a[0] && "input" in a[0] ? a[0] : { input: a[0], output: a[1] };
      const rl = new Interface();
      if (options.output) rl.output = options.output;
      if (options.prompt !== undefined) rl.promptText = options.prompt;
      return rl;
    };
    const readline = { createInterface, Interface, clearLine() {}, cursorTo() {} };
    const questionPromise = (rl, query) => new Promise((r) => rl.question(query, r));
    readline.promises = {
      createInterface(...a) {
        const rl = createInterface(...a);
        const ask = rl.question.bind(rl);
        rl.question = (query) => new Promise((r) => ask(query, r));
        return rl;
      },
    };
    Interface.prototype.question[PROMISIFY] = function (query) {
      return questionPromise(this, query);
    };

    const output = (sink) => {
      const s = Object.assign(new EventEmitter(), {
        isTTY: undefined,
        columns: undefined,
        writable: true,
        write(data, encoding, cb = encoding) {
          if (typeof data !== "string" && !ArrayBuffer.isView(data)) throw new TypeError(`The "chunk" argument must be of type string or an instance of Buffer, TypedArray, or DataView. Received ${data === null ? "null" : `type ${typeof data} (${inspect(data)})`}`);
          sink(typeof data === "string" ? data : new TextDecoder().decode(data));
          if (typeof cb === "function") ticks.push([cb, []]);
          return true;
        },
        end(data) {
          if (data !== undefined) s.write(data);
        },
      });
      return s;
    };
    const err = (s) => {
      if (stderr.length < 8000) stderr += s;
    };
    const stdoutStream = Object.assign(output(write), { fd: 1 });
    const stderrStream = Object.assign(output(err), { fd: 2 });
    Object.assign(process, {
      stdin: stdinStream,
      stdout: stdoutStream,
      stderr: stderrStream,
      argv: ["node", "/work/main.js"],
      argv0: "node",
      execArgv: [],
      env: {},
      platform: "linux",
      arch: "x64",
      pid: 1,
      version: "v22.0.0",
      versions: { node: "22.0.0" },
      exitCode: undefined,
      exit(exitCode) {
        quit(exitCode);
        throw new Exit("exit");
      },
      abort() {
        finish({ kind: "RE", message: "进程异常终止（process.abort）" });
        throw new Exit("abort");
      },
      cwd: () => "/work",
      uptime: () => (performance.now() - t0) / 1000,
      nextTick(fn, ...args) {
        if (typeof fn !== "function") throw new TypeError(`The "callback" argument must be of type function. Received ${inspect(fn)}`);
        ticks.push([fn, args]);
      },
      hrtime: Object.assign(
        (since) => {
          const ns = BigInt(Math.round(performance.now() * 1e6));
          const now = [Number(ns / 1000000000n), Number(ns % 1000000000n)];
          if (!since) return now;
          const d = [now[0] - since[0], now[1] - since[1]];
          return d[1] < 0 ? [d[0] - 1, d[1] + 1e9] : d;
        },
        { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
      ),
      memoryUsage: () => ({ rss: 0, heapTotal: 0, heapUsed: 0, external: 0, arrayBuffers: 0 }),
      emitWarning: (w) => err(`(node:1) ${w}\n`),
    });

    // console: everything but errors and warnings goes to standard output.
    let group = "";
    const counts = new Map(), clocks = new Map();
    const say = (sink) => (...a) => sink(`${group}${group ? format(...a).replaceAll("\n", `\n${group}`) : format(...a)}\n`);
    const log = say(write), warn = say(err);
    const elapsed = (label) => {
      const ms = performance.now() - (clocks.get(label) ?? performance.now());
      return `${label}: ${ms >= 1000 ? `${(ms / 1000).toFixed(3)}s` : `${Number(ms.toFixed(3))}ms`}`;
    };
    const consoleShim = {
      log,
      info: log,
      debug: log,
      warn,
      error: warn,
      trace: (...a) => warn("Trace:", ...a),
      dir: (v, options) => log(inspect(v, options ?? {})),
      dirxml: log,
      assert: (ok, ...a) => {
        if (!ok) warn(...(typeof a[0] === "string" ? [`Assertion failed: ${a[0]}`, ...a.slice(1)] : a.length ? ["Assertion failed:", ...a] : ["Assertion failed"]));
      },
      group: (...a) => {
        if (a.length) log(...a);
        group += "  ";
      },
      groupEnd: () => {
        group = group.slice(2);
      },
      count: (label = "default") => {
        counts.set(label, (counts.get(label) ?? 0) + 1);
        log(`${label}: ${counts.get(label)}`);
      },
      countReset: (label = "default") => void counts.delete(label),
      time: (label = "default") => void clocks.set(label, performance.now()),
      timeLog: (label = "default", ...a) => log(elapsed(label), ...a),
      timeEnd: (label = "default") => {
        log(elapsed(label));
        clocks.delete(label);
      },
      table: (data, properties) => log(...(data === null || typeof data !== "object" ? [data] : [table(data, properties)])),
      clear() {},
    };
    consoleShim.groupCollapsed = consoleShim.group;
    consoleShim.Console = class Console {
      constructor() {
        return consoleShim;
      }
    };

    const fd = (f) => (f === "/dev/stdin" ? 0 : f === "/dev/stdout" ? 1 : f === "/dev/stderr" ? 2 : f === stdinStream ? 0 : f);
    const missing = (call, f) => Object.assign(new Error(`ENOENT: no such file or directory, ${call} '${f}'`), { code: "ENOENT", errno: -2, syscall: call, path: f });
    const encodingOf = (o) => (typeof o === "string" ? o : o?.encoding);
    const fs = {
      readFileSync(file, options) {
        if (fd(file) !== 0) throw missing("open", file);
        const bytes = Buffer.from(take());
        const encoding = encodingOf(options);
        return encoding ? bytes.toString(encoding) : bytes;
      },
      readSync(file, buffer, offset = 0, length = buffer.byteLength - offset) {
        if (typeof offset === "object") ({ offset = 0, length = buffer.byteLength - offset } = offset ?? {});
        if (fd(file) !== 0) throw missing("read", file);
        const bytes = Buffer.from(input.text);
        const part = bytes.subarray(0, length);
        buffer.set(part, offset);
        input.text = bytes.subarray(length).toString();
        return part.length;
      },
      writeSync(file, data) {
        const text = typeof data === "string" ? data : new TextDecoder().decode(data);
        if (fd(file) === 1) write(text);
        else if (fd(file) === 2) err(text);
        else throw missing("write", file);
        return Buffer.byteLength(text);
      },
      writeFileSync(file, data) {
        fs.writeSync(file, typeof data === "string" || ArrayBuffer.isView(data) ? data : String(data));
      },
      appendFileSync: (file, data) => fs.writeFileSync(file, data),
      existsSync: (file) => [0, 1, 2].includes(fd(file)),
      openSync(file) {
        if (![0, 1, 2].includes(fd(file))) throw missing("open", file);
        return fd(file);
      },
      closeSync() {},
      fstatSync: () => ({ size: Buffer.byteLength(input.text), isFile: () => false }),
      createReadStream(file) {
        if (fd(file) !== 0) throw missing("open", file);
        return stdinStream;
      },
      createWriteStream(file) {
        if (fd(file) !== 1) throw missing("open", file);
        return stdoutStream;
      },
      readFile(file, options, cb = options) {
        try {
          const data = fs.readFileSync(file, options);
          setImmediateShim(cb, null, data);
        } catch (e) {
          setImmediateShim(cb, e);
        }
      },
      constants: {},
    };
    fs.promises = { readFile: async (file, options) => fs.readFileSync(file, options), writeFile: async (file, data) => fs.writeFileSync(file, data) };

    const util = {
      inspect,
      format,
      isDeepStrictEqual: (a, b) => deepEqual(a, b),
      promisify: (fn) =>
        fn[PROMISIFY] ??
        ((...args) =>
          new Promise((resolve, reject) => {
            fn(...args, (e, v) => (e ? reject(e) : resolve(v)));
          })),
      callbackify: (fn) => (...args) => {
        const cb = args.pop();
        fn(...args).then((v) => process.nextTick(cb, null, v), (e) => process.nextTick(cb, e));
      },
      inherits(child, parent) {
        Object.defineProperty(child, "super_", { value: parent, writable: true, configurable: true });
        Object.setPrototypeOf(child.prototype, parent.prototype);
      },
      deprecate: (fn) => fn,
      isArray: Array.isArray,
      types: { isPromise: (v) => v instanceof Promise, isDate: (v) => v instanceof Date, isRegExp: (v) => v instanceof RegExp, isMap: (v) => v instanceof Map, isSet: (v) => v instanceof Set, isProxy: () => false, isGeneratorFunction: (v) => tagOf(v) === "GeneratorFunction", isAsyncFunction: (v) => tagOf(v) === "AsyncFunction" },
      TextEncoder: self.TextEncoder,
      TextDecoder: self.TextDecoder,
    };
    util.promisify.custom = PROMISIFY;
    const assert = makeAssert();
    const timerGlobals = { setTimeout: setTimeoutShim, setInterval: setIntervalShim, setImmediate: setImmediateShim, clearTimeout: clear, clearInterval: clear, clearImmediate: clearImmediateShim };
    const modules = {
      fs,
      "fs/promises": fs.promises,
      readline,
      "readline/promises": readline.promises,
      process,
      os: { EOL: "\n", cpus: () => [], platform: () => "linux", type: () => "Linux", tmpdir: () => "/tmp", totalmem: () => 0, freemem: () => 0 },
      util,
      events: EventEmitter,
      assert,
      "assert/strict": assert,
      buffer: { Buffer },
      perf_hooks: { performance: self.performance },
      timers: { ...timerGlobals, promises: promiseTimers },
      "timers/promises": promiseTimers,
      console: consoleShim,
      url: { URL: self.URL, URLSearchParams: self.URLSearchParams },
    };
    const cjsModule = { exports: {}, id: ".", filename: "/work/main.js", loaded: false, children: [], paths: [] };
    const requireShim = Object.assign(
      (name) => {
        const m = Object.hasOwn(modules, String(name).replace(/^node:/, "")) ? modules[String(name).replace(/^node:/, "")] : undefined;
        if (!m) throw Object.assign(new Error(`Cannot find module '${name}'（浏览器评测只提供常用的标准库模块）`), { code: "MODULE_NOT_FOUND" });
        return m;
      },
      { main: cjsModule, cache: {}, resolve: (name) => name },
    );

    Object.assign(self, timerGlobals, { global: self, process, Buffer, console: consoleShim });

    self.addEventListener("unhandledrejection", (event) => {
      event.preventDefault();
      if (done) return;
      const reason = event.reason;
      if (reason instanceof Exit) return;
      if (process.listenerCount("unhandledRejection")) return guarded(() => process.emit("unhandledRejection", reason, event.promise));
      if (reason instanceof Error) return crash(reason);
      finish({ kind: "RE", message: `Promise 被拒绝但没有处理：${inspect(reason)}` });
    });
    self.addEventListener("error", (event) => {
      event.preventDefault();
      crash(event.error ?? event.message);
    });

    const AsyncFunction = (async () => {}).constructor;
    let program;
    try {
      program = new AsyncFunction("exports", "require", "module", "__filename", "__dirname", `${code}\n//# sourceURL=main.js`);
    } catch (e) {
      return finish({ kind: "CE", message: describe(e) });
    }
    let over = false;
    const t0Loop = performance.now();
    program.call(esm ? undefined : cjsModule.exports, cjsModule.exports, requireShim, cjsModule, "/work/main.js", "/work").then(
      () => {
        over = true;
      },
      (e) => {
        over = true;
        crash(e);
      },
    );
    void eventLoop(() => over);
  }

  const EDGE = { topLeft: "┌", topRight: "┐", bottomLeft: "└", bottomRight: "┘" };
  function table(data, properties) {
    const cell = (v) => inspect(v, { depth: v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 2 ? -1 : 0, maxArrayLength: 3, breakLength: Infinity });
    let head, cols;
    if (data instanceof Map) {
      head = ["(iteration index)", "Key", "Values"];
      cols = [[...data].map((_, i) => cell(i)), [...data.keys()].map(cell), [...data.values()].map(cell)];
    } else if (data instanceof Set) {
      head = ["(iteration index)", "Values"];
      cols = [[...data].map((_, i) => cell(i)), [...data].map(cell)];
    } else {
      const index = Object.keys(data), map = {}, values = [];
      let primitives = false;
      index.forEach((k, i) => {
        const item = data[k];
        const simple = item === null || (typeof item !== "function" && typeof item !== "object");
        if (properties === undefined && simple) {
          primitives = true;
          values[i] = cell(item);
        } else {
          for (const p of properties || Object.keys(item)) (map[p] ??= [])[i] = (simple && properties) || !Object.hasOwn(item, p) ? "" : cell(item[p]);
        }
      });
      head = ["(index)", ...Object.keys(map), ...(primitives ? ["Values"] : [])];
      cols = [index, ...Object.values(map), ...(primitives ? [values] : [])];
    }
    const rows = Array.from({ length: Math.max(...cols.map((c) => c.length)) }, (_, j) => cols.map((c) => c[j] ?? ""));
    const widths = head.map((h, i) => Math.max(width(h), ...rows.map((r) => width(r[i]))));
    const line = (r) => `│ ${r.map((c, i) => c + " ".repeat(widths[i] - width(c))).join(" │ ")} │`;
    const rule = (l, m, r) => l + widths.map((w) => "─".repeat(w + 2)).join(m) + r;
    return [rule(EDGE.topLeft, "┬", EDGE.topRight), line(head), rule("├", "┼", "┤"), ...rows.map(line), rule(EDGE.bottomLeft, "┴", EDGE.bottomRight)].join("\n");
  }

  self.onmessage = (event) => start(event.data);
})();
