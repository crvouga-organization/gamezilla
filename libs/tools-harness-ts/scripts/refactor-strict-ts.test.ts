import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import ts from 'typescript';
import { refactorStrictTsSourceFile } from './refactor-strict-ts';

const MINI_LIB_DTS = [
  'interface Object { toString(): string; valueOf(): Object; }',
  'interface Function { apply(thisArg: unknown, argArray?: unknown): unknown; }',
  'interface CallableFunction extends Function {}',
  'interface NewableFunction extends Function {}',
  'interface IArguments { readonly length: number; }',
  'interface RegExp { test(input: string): boolean; }',
  'interface Boolean {}',
  'interface Number { toString(radix?: number): string; }',
  'interface String { readonly length: number; }',
  'interface StringConstructor { (value?: unknown): string; new (value?: unknown): String; }',
  'declare const String: StringConstructor;',
  'interface Array<T> { readonly length: number; [n: number]: T; }',
  'interface ReadonlyArray<T> { readonly length: number; readonly [n: number]: T; }',
  'interface TemplateStringsArray extends ReadonlyArray<string> { readonly raw: readonly string[]; }',
  'type Record<K extends string | number | symbol, T> = { [P in K]: T };',
  'type Readonly<T> = { readonly [P in keyof T]: T[P] };',
  'type Partial<T> = { [P in keyof T]?: T[P] };',
  'type Pick<T, K extends keyof T> = { [P in K]: T[P] };',
  'interface Error { name: string; message: string; }',
  'interface ErrorConstructor { new (message?: string): Error; (message?: string): Error; }',
  'declare const Error: ErrorConstructor;',
  'interface PromiseLike<T> { then<TResult1 = T, TResult2 = never>(onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | undefined | null, onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | undefined | null): PromiseLike<TResult1 | TResult2>; }',
  'interface Promise<T> extends PromiseLike<T> { catch<TResult = never>(onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | undefined | null): Promise<T | TResult>; finally(onfinally?: (() => void) | undefined | null): Promise<T>; }',
  'type Awaited<T> = T extends PromiseLike<infer U> ? Awaited<U> : T;',
  'interface PromiseConstructor {',
  '  new <T>(executor: (resolve: (value: T | PromiseLike<T>) => void, reject: (reason?: unknown) => void) => void): Promise<T>;',
  '  resolve(): Promise<void>;',
  '  resolve<T>(value: T | PromiseLike<T>): Promise<T>;',
  '  reject<T = never>(reason?: unknown): Promise<T>;',
  '}',
  'declare const Promise: PromiseConstructor;',
  'interface Map<K, V> { get(key: K): V | undefined; set(key: K, value: V): this; has(key: K): boolean; }',
  'interface MapConstructor { new <K, V>(): Map<K, V>; }',
  'declare const Map: MapConstructor;',
  '',
].join('\n');

function transformAndTypecheck(
  fileName: string,
  code: string
): {
  readonly text: string;
  readonly changed: boolean;
  readonly counts: Readonly<Record<string, number | undefined>>;
  readonly diagnostics: readonly string[];
} {
  const cache = join(import.meta.dir, '../../../.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'refactor-strict-'));
  try {
    const libPath = join(dir, 'mini-lib.d.ts');
    const filePath = join(dir, fileName);
    writeFileSync(libPath, MINI_LIB_DTS, 'utf8');
    writeFileSync(filePath, code, 'utf8');
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noPropertyAccessFromIndexSignature: true,
      noEmit: true,
      noLib: true,
      types: [],
      skipLibCheck: true,
    };
    const program = ts.createProgram({
      rootNames: [libPath, filePath],
      options,
    });
    const sf = program.getSourceFile(filePath);
    if (sf === undefined) throw new Error('missing source file');
    const first = refactorStrictTsSourceFile(sf, program.getTypeChecker());
    writeFileSync(filePath, first.text, 'utf8');
    const checkProgram = ts.createProgram({
      rootNames: [libPath, filePath],
      options,
    });
    const diagnostics = ts
      .getPreEmitDiagnostics(checkProgram)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    return {
      text: first.text,
      changed: first.changed,
      counts: first.counts,
      diagnostics,
    };
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}

test('rewrites declared property bracket access while preserving index signature access', () => {
  const code = [
    'type Config = { readonly mode: string; readonly count: number };',
    'export function read(cfg: Config, dict: Record<string, unknown>, opt?: Config): string {',
    "  const a = cfg['mode'];",
    "  const b = dict['dynamic'];",
    "  const c = opt?.['mode'] ?? 'none';",
    '  return a + String(b) + c;',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('dot.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('cfg.mode');
  expect(res.text).toContain("dict['dynamic']");
  expect(res.text).toContain('opt?.mode');
  const again = transformAndTypecheck('dot.ts', res.text);
  expect(again.changed).toBe(false);
});

test('converts non-merged interfaces to type aliases and handles extends', () => {
  const code = [
    'export interface Base { readonly id: string }',
    'export interface Child extends Base { readonly count: number }',
    'interface Merged { readonly a: string }',
    'interface Merged { readonly b: number }',
    'export function use(c: Child, m: Merged): number {',
    '  return c.count + m.b + c.id.length + m.a.length;',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('iface.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('export type Base = { readonly id: string };');
  expect(res.text).toContain(
    'export type Child = Base & { readonly count: number };'
  );
  expect(res.text).toContain('interface Merged { readonly a: string }');
  expect(res.text).toContain('interface Merged { readonly b: number }');
  const again = transformAndTypecheck('iface.ts', res.text);
  expect(again.changed).toBe(false);
});

test('rewrites require-await safely with Promise.resolve, Promise.reject, and new Promise', () => {
  const code = [
    'declare function compute(x: number): number;',
    'declare function assertOpen(): void;',
    'export async function pureValue(x: number): Promise<number> {',
    '  return x + 1;',
    '}',
    'export async function voidFn(): Promise<void> {',
    '  assertOpen();',
    '}',
    'export const arrow = async (x: number) => x + 1;',
    'export const throwsSingle = async (): Promise<number> => {',
    "  throw new Error('boom');",
    '};',
    'export const throwsMulti = async (): Promise<number> => {',
    '  assertOpen();',
    "  throw new Error('boom');",
    '};',
    'export const untypedCall = async (x: number) => compute(x);',
    'export async function finallyReturn(): Promise<number> {',
    '  try {',
    '    return compute(1);',
    '  } finally {',
    '    assertOpen();',
    '  }',
    '}',
    'export async function resolveCollision(resolve: number): Promise<number> {',
    '  return compute(resolve);',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('await.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('return Promise.resolve(x + 1);');
  expect(res.text).toContain('export function voidFn(): Promise<void>');
  expect(res.text).toContain('return new Promise<void>((resolve) => {');
  expect(res.text).toContain('assertOpen();\n\n  resolve();\n');
  expect(res.text).toContain(
    'export const arrow = (x: number) => Promise.resolve(x + 1);'
  );
  expect(res.text).toContain(
    "export const throwsSingle = (): Promise<number> => Promise.reject(new Error('boom'));"
  );
  expect(res.text).toContain(
    'export const throwsMulti = (): Promise<number> => new Promise<never>(() => {'
  );
  expect(res.text).toContain(
    'export const untypedCall = async (x: number) => compute(x);'
  );
  expect(res.text).toContain('export async function finallyReturn()');
  expect(res.text).toContain(
    'return new Promise<number>((resolvePromise) => {'
  );
  const again = transformAndTypecheck('await.ts', res.text);
  expect(again.changed).toBe(false);
});

test('preserves generic Promise<T> types and skips generic contextual callbacks', () => {
  const code = [
    'declare function check(): void;',
    'declare function compute(): number;',
    'declare function tx<T>(fn: () => Promise<T>): Promise<T>;',
    'declare function define<T>(cfg: { readonly run: () => Promise<T> }): T;',
    'type Db = { readonly query: <T>(x: T) => Promise<T[]> };',
    'export async function query<T>(val: T): Promise<T[]> {',
    '  check();',
    '  return [val];',
    '}',
    'export const x = tx(async () => compute());',
    'export const d = define({ run: async () => compute() });',
    'export const db: Db = {',
    '  query: async (item) => {',
    '    check();',
    '    return [item];',
    '  },',
    '};',
    '',
  ].join('\n');
  const res = transformAndTypecheck('generic.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('return new Promise<T[]>((resolve) => {');
  expect(res.text).toContain('export const x = tx(async () => compute());');
  expect(res.text).toContain('run: async () => compute()');
  expect(res.text).toContain('query: async (item) => {');
  const again = transformAndTypecheck('generic.ts', res.text);
  expect(again.changed).toBe(false);
});

test('wraps contextual object literal methods in new Promise to preserve async rejections', () => {
  const code = [
    'type Store = { readonly read: (id: string) => Promise<string> };',
    'declare function check(): void;',
    'const map = new Map<string, string>();',
    'export const store: Store = {',
    '  async read(id) {',
    '    check();',
    "    return map.get(id) ?? '';",
    '  },',
    '};',
    '',
  ].join('\n');
  const res = transformAndTypecheck('contextual.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('read(id)');
  expect(res.text).toContain('return new Promise((resolve) => {');
  expect(res.text).toContain("resolve(map.get(id) ?? '');");
  const again = transformAndTypecheck('contextual.ts', res.text);
  expect(again.changed).toBe(false);
});

test('runtime check: transformed throwing Promise function rejects instead of throwing synchronously', async () => {
  const code = [
    'const boom = (): string => {',
    "  throw new Error('sync boom');",
    '};',
    'export async function run(): Promise<string> {',
    '  return boom();',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('runtime.ts', code);
  expect(res.diagnostics).toEqual([]);
  const transpiled = new Bun.Transpiler({ loader: 'ts' }).transformSync(
    res.text
  );
  const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`;
  const mod: unknown = await import(modUrl);
  if (typeof mod !== 'object' || mod === null || !('run' in mod)) {
    throw new Error('missing run export');
  }
  const run = mod.run;
  if (typeof run !== 'function') throw new Error('run is not a function');
  const returned: unknown = run();
  expect(returned).toBeInstanceOf(Promise);
  await expect(returned).rejects.toThrow('sync boom');
});

test('rewrites mixed string+number plus operands and empty arrows cleanly', () => {
  const code = [
    'export function label(name: string, count: number): string {',
    "  const a = name + ': ' + count;",
    '  const b = count + 1;',
    '  const noop: () => void = () => {};',
    '  noop();',
    '  return a + String(b);',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('misc.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('const b = count + 1;');
  expect(res.text).toContain('const noop: () => void = () => undefined;');
  expect(res.text).toContain('`');
  const again = transformAndTypecheck('misc.ts', res.text);
  expect(again.changed).toBe(false);
});

test('keeps test runner callbacks clean when stripping async without await', () => {
  const code = [
    'declare function test(name: string, fn: () => void | Promise<void>): void;',
    "test('sync', async () => {",
    '  const x = 1;',
    '  void x;',
    '});',
    '',
  ].join('\n');
  const res = transformAndTypecheck('sample.test.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain("test('sync', () => {");
});

test('never emits Promise.resolve(voidExpr) and safely wraps void block returns in new Promise', () => {
  const code = [
    'declare function notify(): void;',
    'export const arrowVoid = async () => notify();',
    'export async function blockVoid(): Promise<void> {',
    '  return notify();',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('void.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('export const arrowVoid = async () => notify();');
  expect(res.text).not.toContain('Promise.resolve(notify())');
  expect(res.text).toContain('return new Promise<void>((resolve) => {');
  expect(res.text).toContain('notify(); resolve();');
  const again = transformAndTypecheck('void.ts', res.text);
  expect(again.changed).toBe(false);
});

test('rewrites empty async arrows to Promise.resolve() instead of undefined', () => {
  const code = [
    'export const typed: () => Promise<void> = async () => {};',
    'export const untyped = async () => {};',
    '',
  ].join('\n');
  const res = transformAndTypecheck('empty-async.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain(
    'export const typed: () => Promise<void> = () => Promise.resolve();'
  );
  expect(res.text).toContain('export const untyped = () => Promise.resolve();');
  expect(res.text).not.toContain('() => undefined');
});

test('keeps import.meta.env and process.env bracket-indexed', () => {
  const code = [
    'declare const process: { readonly env: { readonly FOO?: string } & Record<string, string | undefined> };',
    'export function read(): string {',
    "  return String(process.env['FOO'] ?? '');",
    '}',
    'type MetaEnv = { readonly DEV: string } & Record<string, string>;',
    'declare const meta: { readonly env: MetaEnv };',
    "export const isDev = (): boolean => meta.env['DEV'] === 'true';",
    '',
  ].join('\n');
  const res = transformAndTypecheck('env.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain("process.env['FOO']");
  expect(res.text).toContain("meta.env['DEV']");
});

test('skips exhaustive switch endings and circular self-referential interfaces', () => {
  const code = [
    'type Box<T> = { readonly self: () => T };',
    'export interface SelfRef extends Box<SelfRef> { readonly x: number }',
    "export async function route(kind: 'a' | 'b'): Promise<void> {",
    '  switch (kind) {',
    "    case 'a':",
    '      return Promise.resolve();',
    "    case 'b':",
    '      return Promise.resolve();',
    '  }',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('guards.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('export interface SelfRef extends Box<SelfRef>');
  expect(res.text).toContain('export async function route(');
  expect(res.text).not.toContain('}\n  return Promise.resolve();');
});

test('handles void-only untyped async blocks and strips async on pure Promise.resolve/reject arrows', () => {
  const code = [
    'declare function record(): void;',
    'declare function wrap<T>(fn: () => Promise<T>): T;',
    'export const handler = { onChoose: async () => { record(); } };',
    'export const earlyVoid = async (ok: boolean) => { if (!ok) return; record(); };',
    'export const resolvedEmpty = async () => Promise.resolve();',
    'export const resolvedPure = async () => Promise.resolve(42);',
    "export const rejectedPure = async () => Promise.reject(new Error('nope'));",
    'export const genericCb = wrap(async () => { record(); });',
    '',
  ].join('\n');
  const res = transformAndTypecheck('await-extra.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain(
    'onChoose: () => new Promise<void>((resolve) => { record();'
  );
  expect(res.text).toContain(
    'earlyVoid = (ok: boolean) => new Promise<void>((resolve) => {'
  );
  expect(res.text).toContain(
    'export const resolvedEmpty = () => Promise.resolve();'
  );
  expect(res.text).toContain(
    'export const resolvedPure = () => Promise.resolve(42);'
  );
  expect(res.text).toContain(
    "export const rejectedPure = () => Promise.reject(new Error('nope'));"
  );
  expect(res.text).toContain('wrap(async () => { record(); })');
  const again = transformAndTypecheck('await-extra.ts', res.text);
  expect(again.changed).toBe(false);
});
