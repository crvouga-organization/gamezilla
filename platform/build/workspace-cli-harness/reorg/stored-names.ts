#!/usr/bin/env bun
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { parseAllDocuments } from 'yaml';

type StrMap = ReadonlyMap<string, string>;

const METER_FNS = new Set(
  'createCounter,createHistogram,createUpDownCounter,createGauge,createObservableCounter,createObservableGauge,createObservableUpDownCounter'.split(
    ','
  )
);
const SPAN_FNS = new Set(
  'withSpan,startSpan,startActiveSpan,startFlushScope'.split(',')
);
const HONO_FNS = new Set('get,post,put,patch,delete,all,use,route'.split(','));
const METRIC_TYPES = new Set(
  'counter,gauge,histogram,upDownCounter'.split(',')
);
const OPENSLO_KINDS: Readonly<Record<string, string>> = {
  SLO: 'slo',
  SLI: 'sli',
  AlertCondition: 'alert_condition',
  AlertPolicy: 'alert_policy',
  AlertNotificationTarget: 'alert_target',
};
const WORKSPACE_RE = /^@(?:libs|pkgs|apps|product|platform)\//;
const REPO_PATH_RE = /^(?:\.\.?\/|(?:apps|libs|pkgs|product|platform|specs)\/)/;
const CODE_EXT_RE = /\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|toml|md)$/i;

export const findRepoRoot = (cwd = process.cwd()): string =>
  execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  }).trim();
export const isWranglerFile = (p: string): boolean =>
  /(?:^|\/)wrangler\.(?:toml|jsonc)$/.test(p);
export const isOpenSloFile = (p: string): boolean =>
  /\.openslo\.ya?ml$/.test(p);
export const compareStrings = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

export function isExcludedValue(value: string): boolean {
  const t = value.trim();
  return (
    !t ||
    /[\r\n\t]/.test(t) ||
    WORKSPACE_RE.test(t) ||
    REPO_PATH_RE.test(t) ||
    CODE_EXT_RE.test(t)
  );
}

export function isSourceTsFile(relPath: string): boolean {
  if (
    !/\.tsx?$/.test(relPath) ||
    relPath.endsWith('.d.ts') ||
    relPath.includes('node_modules/')
  ) {
    return false;
  }
  if (
    /(?:^|\/)(?:tests|fixtures|fixtures-[^/]+|holdouts|reorg)\//.test(relPath)
  )
    return false;
  return !/\.(?:test|spec|fixture|stories|example)\.tsx?$/.test(relPath);
}

function add(out: Set<string>, kind: string, value: string | null): void {
  if (value === null) return;
  const trimmed = value.trim();
  if (!isExcludedValue(trimmed)) out.add(`${kind}\t${trimmed}`);
}

function keyName(name: ts.PropertyName): string | null {
  return ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
    ? name.text
    : null;
}

function prop(
  obj: ts.ObjectLiteralExpression,
  key: string
): ts.Expression | null {
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p) && keyName(p.name) === key)
      return p.initializer;
  }
  return null;
}

function unwrap(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (
    ts.isAsExpression(cur) ||
    ts.isSatisfiesExpression(cur) ||
    ts.isParenthesizedExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

function resolveStr(raw: ts.Expression, consts: StrMap): string | null {
  const e = unwrap(raw);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))
    return e.text;
  if (ts.isIdentifier(e)) return consts.get(e.text) ?? null;
  if (
    ts.isCallExpression(e) &&
    ts.isIdentifier(e.expression) &&
    e.arguments[0]
  ) {
    const fn = e.expression.text;
    if (fn === 'asKeyword' || fn === 'releaseKvKey') {
      return resolveStr(e.arguments[0], consts);
    }
  }
  return null;
}

function resolvePattern(raw: ts.Expression, consts: StrMap): string | null {
  const simple = resolveStr(raw, consts);
  if (simple !== null) return simple;
  const e = unwrap(raw);
  if (!ts.isTemplateExpression(e)) return null;
  let out = e.head.text;
  for (const s of e.templateSpans) {
    out += (resolveStr(s.expression, consts) ?? '*') + s.literal.text;
  }
  return out;
}

function collectConsts(sf: ts.SourceFile): StrMap {
  const map = new Map<string, string>();
  const walk = (n: ts.Node): void => {
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer
    ) {
      const val = resolveStr(n.initializer, map);
      if (val !== null) map.set(n.name.text, val);
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return map;
}

function extractSqlDdl(text: string, out: Set<string>): void {
  const re =
    /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?/gi;
  for (const m of text.matchAll(re)) add(out, 'table', m[1] ?? null);
}

function addCols(
  table: string,
  expr: ts.Expression | null,
  out: Set<string>
): void {
  if (!expr) return;
  const obj = unwrap(expr);
  if (!ts.isObjectLiteralExpression(obj)) return;
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p)) {
      const col = keyName(p.name);
      if (col) add(out, 'column', `${table}.${col}`);
    }
  }
}

function extractDefineTable(
  arg: ts.Expression,
  consts: StrMap,
  out: Set<string>
): void {
  const obj = unwrap(arg);
  if (!ts.isObjectLiteralExpression(obj)) return;
  const nameExpr = prop(obj, 'name');
  const table = nameExpr ? resolveStr(nameExpr, consts) : null;
  if (!table) return;
  add(out, 'table', table);
  addCols(table, prop(obj, 'columns'), out);
  addCols(table, prop(obj, 'retiredColumns'), out);
}

function extractDefineSchema(arg: ts.Expression, out: Set<string>): void {
  const obj = unwrap(arg);
  if (!ts.isObjectLiteralExpression(obj)) return;
  const tExpr = prop(obj, 'tables');
  const tObj = tExpr ? unwrap(tExpr) : null;
  if (!tObj || !ts.isObjectLiteralExpression(tObj)) return;
  for (const p of tObj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    const tName = keyName(p.name);
    if (!tName) continue;
    add(out, 'table', tName);
    addCols(tName, p.initializer, out);
  }
}

function extractMetricObj(
  obj: ts.ObjectLiteralExpression,
  consts: StrMap,
  out: Set<string>
): void {
  const typeExpr = prop(obj, 'type');
  const nameExpr = prop(obj, 'name');
  if (!typeExpr || !nameExpr || !prop(obj, 'unit')) return;
  const mType = resolveStr(typeExpr, consts);
  if (!mType || !METRIC_TYPES.has(mType)) return;
  add(out, 'metric', resolveStr(nameExpr, consts));
  const dExpr = prop(obj, 'dimensions');
  const dObj = dExpr ? unwrap(dExpr) : null;
  if (!dObj || !ts.isObjectLiteralExpression(dObj)) return;
  for (const p of dObj.properties) {
    if (ts.isPropertyAssignment(p)) add(out, 'attribute', keyName(p.name));
  }
}

function extractTopics(node: ts.Node, consts: StrMap, out: Set<string>): void {
  const walk = (n: ts.Node): void => {
    if (ts.isTemplateExpression(n)) {
      const p = resolvePattern(n, consts);
      if (p && /^[a-z0-9_-]+:/.test(p)) add(out, 'topic', p);
      return;
    }
    if (ts.isStringLiteral(n) && /^[a-z0-9_-]+:[a-z0-9_*:-]*$/i.test(n.text)) {
      add(out, 'topic', n.text);
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
}

function isRoute(v: string): boolean {
  return (
    v.startsWith('/') &&
    !v.startsWith('//') &&
    !v.includes(' ') &&
    !CODE_EXT_RE.test(v)
  );
}

function objStr(
  arg: ts.Expression,
  key: string,
  consts: StrMap
): string | null {
  const obj = unwrap(arg);
  if (!ts.isObjectLiteralExpression(obj)) return null;
  const e = prop(obj, key);
  return e ? resolveStr(e, consts) : null;
}

const CALL_HANDLERS = new Map<
  string,
  (arg: ts.Expression, c: StrMap, out: Set<string>) => void
>([
  ['defineTable', extractDefineTable],
  ['defineSchema', (a, _c, o) => extractDefineSchema(a, o)],
  ['defineRoom', (a, c, o) => add(o, 'room', objStr(a, 'name', c))],
  ['createMessageNamespace', (a, c, o) => add(o, 'room', resolveStr(a, c))],
  ['asKeyword', (a, c, o) => add(o, 'kv_key', resolveStr(a, c))],
  ['releaseKvKey', (a, c, o) => add(o, 'kv_key', resolveStr(a, c))],
  ['createKvState', (a, c, o) => add(o, 'kv_key', objStr(a, 'key', c))],
  [
    'createBrowserObjectStore',
    (a, c, o) => add(o, 'object_store_prefix', objStr(a, 'baseDir', c)),
  ],
  ['ruleKey', (a, c, o) => add(o, 'alert', resolvePattern(a, c))],
]);

function handleMethod(
  m: string,
  arg: ts.Expression,
  c: StrMap,
  out: Set<string>
): void {
  if (m === 'withPrefix') add(out, 'object_store_prefix', resolveStr(arg, c));
  else if (METER_FNS.has(m)) add(out, 'metric', resolveStr(arg, c));
  else if (SPAN_FNS.has(m)) add(out, 'span', resolvePattern(arg, c));
  else if (m === 'setAttribute') add(out, 'attribute', resolveStr(arg, c));
  else if (HONO_FNS.has(m)) {
    const val = resolveStr(arg, c);
    if (val && isRoute(val)) add(out, 'route', val);
  } else if (m === 'publish' || m === 'subscribe') {
    const val = resolvePattern(arg, c);
    if (val && /^[a-z0-9_.:*-]+$/i.test(val)) add(out, 'topic', val);
  }
}

function handleCall(n: ts.CallExpression, c: StrMap, out: Set<string>): void {
  const arg = n.arguments[0];
  if (!arg) return;
  if (ts.isIdentifier(n.expression)) {
    const fn = n.expression.text;
    const h = CALL_HANDLERS.get(fn);
    if (h) h(arg, c, out);
    else if (SPAN_FNS.has(fn)) add(out, 'span', resolvePattern(arg, c));
  } else if (ts.isPropertyAccessExpression(n.expression)) {
    handleMethod(n.expression.name.text, arg, c, out);
  }
}

function addObjVals(
  obj: ts.ObjectLiteralExpression,
  kind: string,
  c: StrMap,
  out: Set<string>
): void {
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p))
      add(out, kind, resolveStr(p.initializer, c));
  }
}

function handleVar(
  n: ts.VariableDeclaration,
  c: StrMap,
  out: Set<string>
): void {
  if (!ts.isIdentifier(n.name) || !n.initializer) return;
  const name = n.name.text;
  const init = unwrap(n.initializer);
  if (name === 'ATTR' && ts.isObjectLiteralExpression(init))
    addObjVals(init, 'attribute', c, out);
  else if (name === 'ObjectStorePrefix' && ts.isObjectLiteralExpression(init)) {
    addObjVals(init, 'object_store_prefix', c, out);
  } else if (name === 'PIPELINE_ALERTS') {
    const walk = (x: ts.Node): void => {
      if (ts.isObjectLiteralExpression(x) && prop(x, 'severity')) {
        const k = prop(x, 'key');
        if (k) add(out, 'alert', resolveStr(k, c));
      }
      ts.forEachChild(x, walk);
    };
    walk(init);
  } else if (/_TOPIC$/.test(name)) add(out, 'topic', resolveStr(init, c));
  else if (/(?:_PATH|_ROUTE|_ENDPOINT|_PATH_PREFIX)$/.test(name)) {
    const v = resolveStr(init, c);
    if (v && isRoute(v)) add(out, 'route', v);
  }
}

function visitTs(
  n: ts.Node,
  sf: ts.SourceFile,
  c: StrMap,
  out: Set<string>
): void {
  if (ts.isCallExpression(n)) handleCall(n, c, out);
  else if (ts.isVariableDeclaration(n)) handleVar(n, c, out);
  else if (ts.isObjectLiteralExpression(n)) {
    extractMetricObj(n, c, out);
    const pExpr = prop(n, 'path');
    if (pExpr && prop(n, 'component')) {
      const v = resolveStr(pExpr, c);
      if (v && isRoute(v)) add(out, 'route', v);
    }
  } else if (
    ts.isNewExpression(n) &&
    ts.isIdentifier(n.expression) &&
    n.expression.text === 'ObjectStoreWithPrefix' &&
    n.arguments?.[1]
  ) {
    add(out, 'object_store_prefix', resolveStr(n.arguments[1], c));
  } else if (
    ts.isTaggedTemplateExpression(n) &&
    ts.isIdentifier(n.tag) &&
    n.tag.text === 'sql'
  ) {
    extractSqlDdl(n.template.getText(sf), out);
  } else if (ts.isStringLiteral(n) && n.text.includes('CREATE TABLE')) {
    extractSqlDdl(n.text, out);
  } else if (
    ts.isSatisfiesExpression(n) &&
    ts.isTypeReferenceNode(n.type) &&
    ts.isIdentifier(n.type.typeName) &&
    n.type.typeName.text === 'TopicMap'
  ) {
    extractTopics(n.expression, c, out);
  }
  ts.forEachChild(n, (child) => visitTs(child, sf, c, out));
}

export function extractFromTypeScript(
  content: string,
  fileHint = 'file.ts'
): readonly string[] {
  const out = new Set<string>();
  const kind = fileHint.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    fileHint,
    content,
    ts.ScriptTarget.Latest,
    true,
    kind
  );
  const consts = collectConsts(sf);
  visitTs(sf, sf, consts, out);
  if (/(?:topic-map|topics)\.tsx?$/.test(fileHint))
    extractTopics(sf, consts, out);
  return [...out].sort(compareStrings);
}

function asRec(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
const asArr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 ? v : null;

function extractWranglerBindings(
  root: Record<string, unknown>,
  out: Set<string>
): void {
  const assets = asRec(root['assets']);
  add(out, 'wrangler_binding', str(assets?.['binding']));
  for (const r of asArr(assets?.['run_worker_first'])) {
    add(out, 'wrangler_route', str(r));
  }
  for (const item of asArr(asRec(root['durable_objects'])?.['bindings'])) {
    const rec = asRec(item);
    add(out, 'wrangler_binding', str(rec?.['name']));
    add(out, 'wrangler_class', str(rec?.['class_name']));
  }
  const lists =
    'kv_namespaces,r2_buckets,d1_databases,hyperdrive,services,analytics_engine_datasets,vectorize'.split(
      ','
    );
  for (const key of lists) {
    for (const item of asArr(root[key])) {
      add(out, 'wrangler_binding', str(asRec(item)?.['binding']));
    }
  }
  for (const item of asArr(asRec(root['queues'])?.['producers'])) {
    add(out, 'wrangler_binding', str(asRec(item)?.['binding']));
  }
  add(out, 'wrangler_binding', str(asRec(root['ai'])?.['binding']));
  add(out, 'wrangler_binding', str(asRec(root['browser'])?.['binding']));
}

function extractWranglerMigs(
  root: Record<string, unknown>,
  out: Set<string>
): void {
  for (const mig of asArr(root['migrations'])) {
    const rec = asRec(mig);
    if (!rec) continue;
    add(out, 'wrangler_migration_tag', str(rec['tag']));
    for (const k of ['new_classes', 'new_sqlite_classes', 'deleted_classes']) {
      for (const cls of asArr(rec[k])) add(out, 'wrangler_class', str(cls));
    }
    for (const ren of asArr(rec['renamed_classes'])) {
      const rr = asRec(ren);
      add(out, 'wrangler_class', str(rr?.['from']));
      add(out, 'wrangler_class', str(rr?.['to']));
    }
  }
}

export function extractFromWrangler(
  content: string,
  fileHint = 'wrangler.toml'
): readonly string[] {
  const cleanJsonc = content
    .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) =>
      m.startsWith('"') ? m : ''
    )
    .replace(/,\s*([}\]])/g, '$1');
  const root = asRec(
    fileHint.endsWith('.jsonc')
      ? JSON.parse(cleanJsonc)
      : Bun.TOML.parse(content)
  );
  if (!root) return [];
  const out = new Set<string>();
  add(out, 'wrangler_worker', str(root['name']));
  extractWranglerBindings(root, out);
  extractWranglerMigs(root, out);
  for (const cron of asArr(asRec(root['triggers'])?.['crons']))
    add(out, 'wrangler_cron', str(cron));
  for (const r of asArr(root['routes'])) {
    add(out, 'wrangler_route', str(asRec(r)?.['pattern']) ?? str(r));
  }
  add(out, 'wrangler_route', str(root['route']));
  return [...out].sort(compareStrings);
}

export function extractFromOpenSlo(content: string): readonly string[] {
  const out = new Set<string>();
  for (const doc of parseAllDocuments(content)) {
    const rec = asRec(doc.toJSON());
    const kind = str(rec?.['kind']);
    const name = str(asRec(rec?.['metadata'])?.['name']);
    const mapped =
      kind && Object.hasOwn(OPENSLO_KINDS, kind)
        ? OPENSLO_KINDS[kind]
        : undefined;
    if (mapped && name) add(out, mapped, name);
  }
  return [...out].sort(compareStrings);
}

export function collectStoredNames(repoRoot: string): readonly string[] {
  const tracked = execFileSync('git', ['ls-files'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter((p) => p.length > 0);
  const all = new Set<string>();
  for (const rel of tracked) {
    const abs = join(repoRoot, rel);
    if (!fs.existsSync(abs)) continue;
    let lines: readonly string[] = [];
    if (isSourceTsFile(rel))
      lines = extractFromTypeScript(fs.readFileSync(abs, 'utf8'), rel);
    else if (isWranglerFile(rel))
      lines = extractFromWrangler(fs.readFileSync(abs, 'utf8'), rel);
    else if (isOpenSloFile(rel))
      lines = extractFromOpenSlo(fs.readFileSync(abs, 'utf8'));
    for (const line of lines) all.add(line);
  }
  return [...all].sort(compareStrings);
}

export function countByKind(
  lines: readonly string[]
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const line of lines) {
    const tab = line.indexOf('\t');
    const kind = tab === -1 ? 'unknown' : line.slice(0, tab);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function main(): void {
  const argv = process.argv.slice(2);
  let outPath: string | undefined;
  let rootArg: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') outPath = argv[++i];
    else if (argv[i] === '--root') rootArg = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i] ?? ''}`);
  }
  const lines = collectStoredNames(rootArg ? resolve(rootArg) : findRepoRoot());
  const body = lines.length > 0 ? `${lines.join('\n')}\n` : '';
  if (outPath !== undefined) {
    const abs = resolve(outPath);
    fs.mkdirSync(dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body, 'utf8');
    process.stderr.write(`wrote ${lines.length} stored names to ${outPath}\n`);
  } else process.stdout.write(body);
}

if (import.meta.main) main();
