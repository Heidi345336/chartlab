// Pine Script (TradingView) strategies -> ChartLab bots.
// Supports a practical subset of Pine v5/v6 strategies:
//   inputs (input, input.int, input.float, input.bool), top-level variables, history refs x[1],
//   maths/compare/logic/ternary, ta.ema/sma/rma/wma/rsi/atr/highest/lowest/change/stdev/crossover/crossunder/cross,
//   math.abs/max/min/round, nz, na, and inside if blocks: strategy.entry, strategy.close, strategy.close_all,
//   strategy.exit (stop=, limit=). Drawing calls (plot, plotshape, bgcolor, ...) are ignored.
// Anything else stops with a plain message naming the line, rather than running something different.
import type { BotContext, BotDefinition, Candle } from "@chartlab/contract";
import { atr as atrFn, ema as emaFn, rsi as rsiFn, sma as smaFn } from "./indicators.js";

type Arr = Float64Array;
type Val = number | string | Arr;
type Node =
  | { k: "num"; v: number } | { k: "str"; v: string } | { k: "id"; name: string }
  | { k: "call"; fn: string; args: Node[]; named: Record<string, Node> }
  | { k: "idx"; of: Node; at: Node } | { k: "un"; op: string; a: Node } | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "tern"; c: Node; a: Node; b: Node };
type Stmt =
  | { k: "assign"; name: string; e: Node; line: number }
  | { k: "if"; c: Node; body: Stmt[]; orelse: Stmt[]; line: number }
  | { k: "call"; e: Node & { k: "call" }; line: number };

export class PineError extends Error {}
const fail = (line: number, msg: string): never => { throw new PineError(`Pine line ${line}: ${msg}`); };

// ---------- lexer ----------
interface Tok { t: "num" | "str" | "id" | "op"; v: string }
function lex(src: string, line: number): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === " " || ch === "\t") { i++; continue; }
    if (src.startsWith("//", i)) break;
    const num = /^(\d+\.?\d*(e[+-]?\d+)?|\.\d+)/i.exec(src.slice(i));
    if (num) { out.push({ t: "num", v: num[0] }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i));
    if (id) { out.push({ t: "id", v: id[0] }); i += id[0].length; continue; }
    if (ch === '"' || ch === "'") {
      const end = src.indexOf(ch, i + 1);
      if (end < 0) fail(line, "a string is not closed");
      out.push({ t: "str", v: src.slice(i + 1, end) }); i = end + 1; continue;
    }
    const op = ["==", "!=", ">=", "<=", ":=", "+=", "-=", "=>"].find((o) => src.startsWith(o, i)) ?? ("+-*/%<>()[],?:=".includes(ch) ? ch : null);
    if (!op) fail(line, `unexpected character "${ch}"`);
    out.push({ t: "op", v: op! }); i += op!.length;
  }
  return out;
}

// ---------- parser (one expression) ----------
function parseExpr(toks: Tok[], line: number): Node {
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const isKw = (v: string) => peek()?.t === "id" && peek()!.v === v;
  const expect = (v: string) => { if (!isOp(v)) fail(line, `expected "${v}"`); p++; };
  const tern = (): Node => {
    const c = or();
    if (isOp("?")) { p++; const a = tern(); expect(":"); const b = tern(); return { k: "tern", c, a, b }; }
    return c;
  };
  const or = (): Node => { let a = and(); while (isKw("or")) { p++; a = { k: "bin", op: "or", a, b: and() }; } return a; };
  const and = (): Node => { let a = not(); while (isKw("and")) { p++; a = { k: "bin", op: "and", a, b: not() }; } return a; };
  const not = (): Node => { if (isKw("not")) { p++; return { k: "un", op: "not", a: not() }; } return cmp(); };
  const cmp = (): Node => {
    let a = add();
    while (["==", "!=", ">", "<", ">=", "<="].some(isOp)) { const op = toks[p++]!.v; a = { k: "bin", op, a, b: add() }; }
    return a;
  };
  const add = (): Node => { let a = mul(); while (isOp("+") || isOp("-")) { const op = toks[p++]!.v; a = { k: "bin", op, a, b: mul() }; } return a; };
  const mul = (): Node => { let a = unary(); while (isOp("*") || isOp("/") || isOp("%")) { const op = toks[p++]!.v; a = { k: "bin", op, a, b: unary() }; } return a; };
  const unary = (): Node => { if (isOp("-")) { p++; return { k: "un", op: "-", a: unary() }; } if (isOp("+")) { p++; return unary(); } return postfix(); };
  const postfix = (): Node => {
    let a = primary();
    while (isOp("[")) { p++; const at = tern(); expect("]"); a = { k: "idx", of: a, at }; }
    return a;
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) return fail(line, "the line ends too early");
    if (t.t === "num") return { k: "num", v: Number(t.v) };
    if (t.t === "str") return { k: "str", v: t.v };
    if (t.t === "op" && t.v === "(") { const e = tern(); expect(")"); return e; }
    if (t.t === "id") {
      if (t.v === "true") return { k: "num", v: 1 };
      if (t.v === "false") return { k: "num", v: 0 };
      if (isOp("(")) {
        p++;
        const args: Node[] = [], named: Record<string, Node> = {};
        while (!isOp(")")) {
          if (peek()?.t === "id" && toks[p + 1]?.t === "op" && toks[p + 1]!.v === "=") { const n = toks[p]!.v; p += 2; named[n] = tern(); }
          else args.push(tern());
          if (isOp(",")) p++; else break;
        }
        expect(")");
        return { k: "call", fn: t.v, args, named };
      }
      return { k: "id", name: t.v };
    }
    return fail(line, `unexpected "${t.v}"`);
  };
  const e = tern();
  if (p < toks.length) fail(line, `unexpected "${toks[p]!.v}"`);
  return e;
}

// ---------- statements ----------
const TYPES = new Set(["var", "varip", "float", "int", "bool", "string", "series", "simple", "const"]);
const IGNORED = /^(plot|plotshape|plotchar|plotarrow|plotcandle|plotbar|bgcolor|barcolor|fill|hline|alert|alertcondition|label\.|line\.|box\.|table\.|log\.|runtime\.)/;

function parse(code: string): { name: string; stmts: Stmt[] } {
  const raw = code.replace(/\r/g, "").split("\n");
  // Join wrapped lines: a line ending in an operator/comma/open bracket, or a continuation indented by a non-multiple of 4.
  const lines: { text: string; indent: number; no: number }[] = [];
  raw.forEach((l, i) => {
    const text = l.replace(/\/\/.*$/, "").replace(/\s+$/, "");
    if (!text.trim()) return;
    const indent = (/^[ \t]*/.exec(text)![0]).replace(/\t/g, "    ").length;
    const prev = lines[lines.length - 1];
    const openBrackets = prev ? (prev.text.match(/\(/g)?.length ?? 0) - (prev.text.match(/\)/g)?.length ?? 0) : 0;
    if (prev && (openBrackets > 0 || /[,(+\-*/=?:]$|\band$|\bor$/.test(prev.text.trim()) || (indent > prev.indent && indent % 4 !== 0))) {
      prev.text += " " + text.trim();
    } else lines.push({ text, indent, no: i + 1 });
  });
  let name = "Pine strategy";
  let i = 0;
  const block = (indent: number): Stmt[] => {
    const out: Stmt[] = [];
    while (i < lines.length && lines[i]!.indent >= indent) {
      const { text, indent: ind, no } = lines[i]!;
      if (ind > indent) fail(no, "unexpected indentation");
      i++;
      const t = text.trim();
      if (/^(strategy|indicator)\s*\(/.test(t)) {
        const m = /^\w+\s*\(\s*(?:title\s*=\s*)?["']([^"']*)["']/.exec(t);
        if (t.startsWith("indicator")) fail(no, "this is an indicator script. Only Pine strategies (strategy(...)) can run as bots");
        if (m) name = m[1]!;
        continue;
      }
      if (/^(if)\b/.test(t)) {
        const c = parseExpr(lex(t.slice(2), no), no);
        const childIndent = lines[i] && lines[i]!.indent > ind ? lines[i]!.indent : fail(no, "the if has no indented lines under it");
        const body = block(childIndent);
        let orelse: Stmt[] = [];
        if (i < lines.length && lines[i]!.indent === ind && /^else\b/.test(lines[i]!.text.trim())) {
          const et = lines[i]!.text.trim(), eno = lines[i]!.no;
          i++;
          if (/^else\s+if\b/.test(et)) {
            // "else if" = else with a nested if: re-read this line as an if.
            i--; lines[i] = { ...lines[i]!, text: " ".repeat(ind) + et.replace(/^else\s+/, "") };
            orelse = block(ind).slice(0, 1);
          } else {
            const ci = lines[i] && lines[i]!.indent > ind ? lines[i]!.indent : fail(eno, "the else has no indented lines under it");
            orelse = block(ci);
          }
        }
        out.push({ k: "if", c, body, orelse, line: no });
        continue;
      }
      if (/^(for|while|switch)\b/.test(t) || /=>/.test(t)) fail(no, "loops, switch and your own functions are not supported yet");
      if (/^(import|export|type|method)\b/.test(t)) fail(no, "libraries and types are not supported");
      if (IGNORED.test(t)) continue;
      const toks = lex(t, no);
      let k = 0;
      while (toks[k]?.t === "id" && TYPES.has(toks[k]!.v) && toks[k + 1]?.t === "id") k++;
      if (toks[k]?.t === "op" && toks[k]!.v === "[") fail(no, "tuple assignments like [a, b] = ... are not supported yet");
      if (toks[k]?.t === "id" && toks[k + 1]?.t === "op" && ["=", ":=", "+=", "-="].includes(toks[k + 1]!.v)) {
        const nm = toks[k]!.v, op = toks[k + 1]!.v;
        let e = parseExpr(toks.slice(k + 2), no);
        if (op === "+=" || op === "-=") e = { k: "bin", op: op[0]!, a: { k: "id", name: nm }, b: e };
        out.push({ k: "assign", name: nm, e, line: no });
        continue;
      }
      const e = parseExpr(toks, no);
      if (e.k !== "call") fail(no, "this line does nothing");
      out.push({ k: "call", e: e as Node & { k: "call" }, line: no });
    }
    return out;
  };
  const stmts = block(0);
  return { name, stmts };
}

// ---------- evaluation (whole series at once) ----------
const isArr = (v: Val): v is Arr => v instanceof Float64Array;
function toArr(v: Val, n: number, line: number): Arr {
  if (isArr(v)) return v;
  if (typeof v === "string") return fail(line, "text can't be used as a number");
  return new Float64Array(n).fill(v);
}
const fromNull = (s: (number | null)[]): Arr => Float64Array.from(s, (x) => (x === null ? NaN : x));
const scalar = (v: Val, line: number, what: string): number => {
  if (typeof v === "number") return v;
  return fail(line, `${what} must be a fixed number (an input or a constant), not a changing series`);
};

/** Runs a series function only from the first valid value, so na at the start doesn't poison it. */
function onValid(src: Arr, f: (vals: number[]) => (number | null)[]): Arr {
  let s = 0;
  while (s < src.length && Number.isNaN(src[s]!)) s++;
  const out = new Float64Array(src.length).fill(NaN);
  if (s >= src.length) return out;
  const r = f(Array.from(src.subarray(s)));
  for (let i = 0; i < r.length; i++) out[s + i] = r[i] ?? NaN;
  return out;
}
function rolling(src: Arr, len: number, f: (w: Arr) => number): Arr {
  const out = new Float64Array(src.length).fill(NaN);
  for (let i = len - 1; i < src.length; i++) out[i] = f(src.subarray(i - len + 1, i + 1));
  return out;
}

export interface PineProgram { name: string; inputs: Record<string, number>; run(candles: readonly Candle[], inputs: Record<string, number>): PineSeries }
interface Action { kind: "entry" | "close" | "close_all" | "exit"; side?: "long" | "short"; id?: string; from?: string; cond: Arr; stop?: Arr; limit?: Arr }
interface PineSeries { actions: Action[]; atr: Arr }

export function compilePine(code: string): PineProgram {
  const { name, stmts } = parse(code);
  // Collect inputs first (defaults become bot inputs the user can change).
  const inputs: Record<string, number> = {};
  const walk = (ss: Stmt[]) => ss.forEach((s) => {
    if (s.k === "assign" && s.e.k === "call" && /^input(\.(int|float|bool|source))?$/.test(s.e.fn)) {
      if (s.e.fn === "input.source") return;
      const d = s.e.args[0] ?? s.e.named.defval;
      inputs[s.name] = d?.k === "num" ? d.v : d?.k === "un" && d.a.k === "num" ? -d.a.v : 0;
    }
    if (s.k === "if") { walk(s.body); walk(s.orelse); }
  });
  walk(stmts);

  const run = (candles: readonly Candle[], vals: Record<string, number>): PineSeries => {
    const n = candles.length;
    const O = Float64Array.from(candles, (c) => c.open), H = Float64Array.from(candles, (c) => c.high);
    const L = Float64Array.from(candles, (c) => c.low), C = Float64Array.from(candles, (c) => c.close);
    const env = new Map<string, Val>([
      ["open", O], ["high", H], ["low", L], ["close", C],
      ["hl2", H.map((h, i) => (h + L[i]!) / 2)], ["hlc3", H.map((h, i) => (h + L[i]! + C[i]!) / 3)],
      ["ohlc4", O.map((o, i) => (o + H[i]! + L[i]! + C[i]!) / 4)],
      ["bar_index", Float64Array.from(candles, (_, i) => i)], ["time", Float64Array.from(candles, (c) => c.time * 1000)],
      ["na", NaN], ["strategy.long", "long"], ["strategy.short", "short"], ["volume", new Float64Array(n).fill(NaN)],
    ]);
    const map2 = (a: Val, b: Val, line: number, f: (x: number, y: number) => number): Val => {
      if (typeof a === "number" && typeof b === "number") return f(a, b);
      const A = toArr(a, n, line), B = toArr(b, n, line);
      return A.map((x, i) => f(x, B[i]!));
    };
    const truthy = (x: number) => !Number.isNaN(x) && x !== 0;
    const ev = (e: Node, line: number): Val => {
      switch (e.k) {
        case "num": return e.v;
        case "str": return e.v;
        case "id": {
          if (e.name in vals) return vals[e.name]!;
          const v = env.get(e.name);
          if (v === undefined) return fail(line, `"${e.name}" is not supported (or used before it is set)`);
          return v;
        }
        case "un": {
          const a = ev(e.a, line);
          return e.op === "-" ? map2(a, 0, line, (x) => -x) : map2(a, 0, line, (x) => (truthy(x) ? 0 : 1));
        }
        case "bin": {
          const a = ev(e.a, line), b = ev(e.b, line);
          const f: Record<string, (x: number, y: number) => number> = {
            "+": (x, y) => x + y, "-": (x, y) => x - y, "*": (x, y) => x * y, "/": (x, y) => x / y, "%": (x, y) => x % y,
            ">": (x, y) => (Number.isNaN(x) || Number.isNaN(y) ? NaN : +(x > y)), "<": (x, y) => (Number.isNaN(x) || Number.isNaN(y) ? NaN : +(x < y)),
            ">=": (x, y) => (Number.isNaN(x) || Number.isNaN(y) ? NaN : +(x >= y)), "<=": (x, y) => (Number.isNaN(x) || Number.isNaN(y) ? NaN : +(x <= y)),
            "==": (x, y) => +(x === y), "!=": (x, y) => +(x !== y),
            and: (x, y) => +(truthy(x) && truthy(y)), or: (x, y) => +(truthy(x) || truthy(y)),
          };
          return map2(a, b, line, f[e.op]!);
        }
        case "tern": {
          const c = toArr(ev(e.c, line), n, line), a = toArr(ev(e.a, line), n, line), b = toArr(ev(e.b, line), n, line);
          return c.map((x, i) => (truthy(x) ? a[i]! : b[i]!));
        }
        case "idx": {
          const a = toArr(ev(e.of, line), n, line), k = Math.round(scalar(ev(e.at, line), line, "The [ ] offset"));
          return a.map((_, i) => (i - k >= 0 && i - k < n ? a[i - k]! : NaN));
        }
        case "call": return call(e, line);
      }
    };
    const arg = (e: Node & { k: "call" }, i: number, name: string, line: number): Val => {
      const a = e.args[i] ?? e.named[name];
      if (!a) return fail(line, `${e.fn} needs a "${name}" value`);
      return ev(a, line);
    };
    const len = (e: Node & { k: "call" }, i: number, line: number) => Math.max(1, Math.round(scalar(arg(e, i, "length", line), line, `The length in ${e.fn}`)));
    const src = (e: Node & { k: "call" }, line: number) => toArr(arg(e, 0, "source", line), n, line);
    const cross = (e: Node & { k: "call" }, line: number, dir: 1 | -1 | 0) => {
      const a = toArr(arg(e, 0, "source1", line), n, line), b = toArr(arg(e, 1, "source2", line), n, line);
      return a.map((x, i) => {
        if (i === 0) return 0;
        const up = x > b[i]! && a[i - 1]! <= b[i - 1]!, dn = x < b[i]! && a[i - 1]! >= b[i - 1]!;
        return +(dir === 1 ? up : dir === -1 ? dn : up || dn);
      });
    };
    const call = (e: Node & { k: "call" }, line: number): Val => {
      switch (e.fn) {
        case "input": case "input.int": case "input.float": case "input.bool": return fail(line, "inputs must be set straight into a variable, e.g. len = input.int(14)");
        case "input.source": return arg(e, 0, "defval", line);
        case "ta.ema": return onValid(src(e, line), (v) => emaFn(v, len(e, 1, line)));
        case "ta.sma": return onValid(src(e, line), (v) => smaFn(v, len(e, 1, line)));
        case "ta.rsi": return onValid(src(e, line), (v) => rsiFn(v, len(e, 1, line)));
        case "ta.rma": { const l = len(e, 1, line); return onValid(src(e, line), (v) => { const out: (number | null)[] = []; let m: number | null = null; v.forEach((x, i) => { m = i < l - 1 ? null : m === null ? v.slice(0, l).reduce((a, b) => a + b, 0) / l : (m * (l - 1) + x) / l; out.push(m); }); return out; }); }
        case "ta.wma": { const l = len(e, 1, line); return rolling(src(e, line), l, (w) => { let s = 0, d = 0; w.forEach((x, i) => { s += x * (i + 1); d += i + 1; }); return s / d; }); }
        case "ta.atr": return fromNull(atrFn(candles, len(e, 0, line)));
        case "ta.tr": return H.map((h, i) => (i === 0 ? h - L[i]! : Math.max(h - L[i]!, Math.abs(h - C[i - 1]!), Math.abs(L[i]! - C[i - 1]!))));
        case "ta.highest": return e.args.length === 1 ? rolling(H, len(e, 0, line), (w) => Math.max(...w)) : rolling(src(e, line), len(e, 1, line), (w) => Math.max(...w));
        case "ta.lowest": return e.args.length === 1 ? rolling(L, len(e, 0, line), (w) => Math.min(...w)) : rolling(src(e, line), len(e, 1, line), (w) => Math.min(...w));
        case "ta.stdev": return rolling(src(e, line), len(e, 1, line), (w) => { const m = w.reduce((a, b) => a + b, 0) / w.length; return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length); });
        case "ta.change": { const s = src(e, line), k = e.args[1] ? len(e, 1, line) : 1; return s.map((x, i) => (i >= k ? x - s[i - k]! : NaN)); }
        case "ta.crossover": return cross(e, line, 1);
        case "ta.crossunder": return cross(e, line, -1);
        case "ta.cross": return cross(e, line, 0);
        case "math.abs": return map2(arg(e, 0, "number", line), 0, line, (x) => Math.abs(x));
        case "math.round": return map2(arg(e, 0, "number", line), 0, line, (x) => Math.round(x));
        case "math.max": return e.args.slice(1).reduce<Val>((acc, a) => map2(acc, ev(a, line), line, Math.max), arg(e, 0, "number", line));
        case "math.min": return e.args.slice(1).reduce<Val>((acc, a) => map2(acc, ev(a, line), line, Math.min), arg(e, 0, "number", line));
        case "nz": { const r = e.args[1] ? ev(e.args[1], line) : 0; return map2(arg(e, 0, "source", line), r, line, (x, y) => (Number.isNaN(x) ? y : x)); }
        case "na": return map2(arg(e, 0, "x", line), 0, line, (x) => +Number.isNaN(x));
        default: return fail(line, `${e.fn}() is not supported yet`);
      }
    };

    // Run the script top to bottom. Strategy calls become actions with the bars on which they fire.
    const actions: Action[] = [];
    const exec = (ss: Stmt[], guard: Arr | null) => {
      for (const s of ss) {
        if (s.k === "assign") {
          if (s.e.k === "call" && /^input/.test(s.e.fn) && s.e.fn !== "input.source") continue;
          if (guard) fail(s.line, "setting variables inside an if is not supported yet; work it out above with a ? : expression");
          env.set(s.name, ev(s.e, s.line));
        } else if (s.k === "if") {
          const c = toArr(ev(s.c, s.line), n, s.line).map((x) => +truthy(x));
          const g = guard ? c.map((x, i) => x * guard[i]!) : c;
          exec(s.body, g);
          if (s.orelse.length) exec(s.orelse, c.map((x, i) => (1 - x) * (guard ? guard[i]! : 1)));
        } else {
          const e = s.e, cond = guard ?? new Float64Array(n).fill(1);
          if (IGNORED.test(e.fn)) continue;
          if (e.fn === "strategy.entry") {
            const dir = arg(e, 1, "direction", s.line);
            if (dir !== "long" && dir !== "short") fail(s.line, "strategy.entry needs strategy.long or strategy.short");
            if (e.named.limit || e.named.stop) fail(s.line, "limit/stop entries are not supported yet; only market entries");
            const id = arg(e, 0, "id", s.line);
            actions.push({ kind: "entry", side: dir as "long" | "short", id: String(id), cond });
          } else if (e.fn === "strategy.close") actions.push({ kind: "close", cond });
          else if (e.fn === "strategy.close_all") actions.push({ kind: "close_all", cond });
          else if (e.fn === "strategy.exit") {
            if (e.named.loss || e.named.profit || e.named.trail_points || e.named.trail_offset) fail(s.line, "strategy.exit with loss/profit/trailing (in ticks) is not supported yet; use stop= and limit= prices");
            const from = e.args[1] ?? e.named.from_entry;
            const a: Action = { kind: "exit", cond, ...(from ? { from: String(ev(from, s.line)) } : {}) };
            if (e.named.stop) a.stop = toArr(ev(e.named.stop, s.line), n, s.line);
            if (e.named.limit) a.limit = toArr(ev(e.named.limit, s.line), n, s.line);
            actions.push(a);
          } else if (/^strategy\./.test(e.fn)) fail(s.line, `${e.fn}() is not supported yet`);
          else fail(s.line, `${e.fn}() is not supported yet`);
        }
      }
    };
    exec(stmts, null);
    return { actions, atr: fromNull(atrFn(candles, 14)) };
  };
  return { name, inputs, run };
}

/** Wraps a Pine strategy as a bot. With no strategy.exit stop, the stop is 1.5 x ATR(14), so results can be measured in R. */
export function pineBot(code: string, id: string): BotDefinition {
  const prog = compilePine(code);
  let cache: { candles: readonly Candle[]; key: string; s: PineSeries } | null = null;
  return {
    id, name: prog.name,
    description: "Pine Script strategy. Market entries fill at the next bar's open. Stop = strategy.exit stop=, else 1.5 x ATR(14).",
    inputs: { ...prog.inputs },
    onBar(ctx: BotContext<Record<string, number>>) {
      const key = JSON.stringify(ctx.inputs);
      if (!cache || cache.candles !== ctx.candles || cache.key !== key) cache = { candles: ctx.candles, key, s: prog.run(ctx.candles, ctx.inputs) };
      const i = ctx.index, { actions, atr } = cache.s;
      const on = (a: Action) => a.cond[i] === 1;
      const pos = ctx.position;
      for (const a of actions) {
        if (!on(a)) continue;
        if ((a.kind === "close" || a.kind === "close_all") && pos) ctx.close();
      }
      for (const a of actions) {
        if (a.kind !== "entry" || !on(a)) continue;
        if (pos && pos.side === a.side) continue; // Pine ignores a same-direction entry while in a position (no pyramiding)
        if (pos) ctx.close(); // reversal
        const ex = actions.find((x) => x.kind === "exit" && on(x) && (x.from === undefined || x.from === a.id));
        const price = ctx.bar.close;
        const stop = ex?.stop?.[i], limit = ex?.limit?.[i];
        const okStop = stop !== undefined && !Number.isNaN(stop) && (a.side === "long" ? stop < price : stop > price);
        const dist = okStop ? Math.abs(price - stop) : 1.5 * (atr[i] ?? NaN);
        if (!(dist > 0)) continue; // ATR not ready yet
        const okLimit = limit !== undefined && !Number.isNaN(limit) && (a.side === "long" ? limit > price : limit < price);
        const req = { slDistance: dist, ...(okLimit ? { tp: limit } : {}), tag: "pine" };
        if (a.side === "long") ctx.buy(req); else ctx.sell(req);
        break;
      }
    },
  };
}

export const PINE_TEMPLATE = `//@version=5
strategy("Pine EMA cross", overlay = true)

fastLen = input.int(20, "Fast EMA")
slowLen = input.int(50, "Slow EMA")
atrMult = input.float(1.5, "Stop (x ATR)")
rr      = input.float(2.0, "Target (R)")

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
risk = ta.atr(14) * atrMult

if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.entry("Short", strategy.short)

strategy.exit("Exit L", "Long", stop = close - risk, limit = close + risk * rr)
strategy.exit("Exit S", "Short", stop = close + risk, limit = close - risk * rr)
`;

/** True when the code looks like Pine Script rather than TypeScript. */
export const isPine = (code: string) => /^\s*\/\/\s*@version\s*=/m.test(code) || /^\s*strategy\s*\(/m.test(code);
