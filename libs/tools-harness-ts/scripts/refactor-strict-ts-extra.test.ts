import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import ts from 'typescript';
import { refactorStrictTsExtraSourceFile } from './refactor-strict-ts-extra';

const MINI_LIB_DTS = [
  'interface Object { toString(): string; valueOf(): Object; }',
  'interface Function { apply(thisArg: unknown, argArray?: unknown): unknown; }',
  'interface CallableFunction extends Function {}',
  'interface NewableFunction extends Function {}',
  'interface IArguments { readonly length: number; }',
  'interface RegExp { test(input: string): boolean; }',
  'interface Boolean {}',
  'interface BooleanConstructor { (value?: unknown): boolean; new (value?: unknown): Boolean; }',
  'declare const Boolean: BooleanConstructor;',
  'interface Number { toString(radix?: number): string; }',
  'interface NumberConstructor { (value?: unknown): number; new (value?: unknown): Number; }',
  'declare const Number: NumberConstructor;',
  'interface String { readonly length: number; }',
  'interface StringConstructor { (value?: unknown): string; new (value?: unknown): String; }',
  'declare const String: StringConstructor;',
  'interface Array<T> { readonly length: number; [n: number]: T; [Symbol.iterator](): IterableIterator<T>; }',
  'interface ReadonlyArray<T> { readonly length: number; readonly [n: number]: T; [Symbol.iterator](): IterableIterator<T>; }',
  'interface Symbol { readonly description: string | undefined; }',
  'interface SymbolConstructor { readonly iterator: unique symbol; }',
  'declare const Symbol: SymbolConstructor;',
  'interface IterableIterator<T> { next(): { done: boolean; value: T }; }',
  'interface PromiseLike<T> { then<TResult1 = T>(onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null): PromiseLike<TResult1>; }',
  'interface Promise<T> extends PromiseLike<T> {}',
  'interface PromiseWithResolvers<T> { promise: Promise<T>; resolve: (value: T | PromiseLike<T>) => void; reject: (reason?: unknown) => void; }',
  'interface PromiseConstructor { withResolvers<T>(): PromiseWithResolvers<T>; resolve(): Promise<void>; }',
  'declare const Promise: PromiseConstructor;',
  'interface Error { name: string; message: string; }',
  'interface ErrorConstructor { new (message?: string): Error; }',
  'declare const Error: ErrorConstructor;',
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
  const dir = mkdtempSync(join(cache, 'refactor-strict-extra-'));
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
      noUncheckedIndexedAccess: true,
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
    const first = refactorStrictTsExtraSourceFile(sf, program.getTypeChecker());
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

test('rewrites local Promise.withResolvers<void>() to <undefined> and updates 0-arg resolve calls', () => {
  const code = [
    'export function gate(): Promise<void> {',
    '  const deferred = Promise.withResolvers<void>();',
    '  deferred.resolve();',
    '  return deferred.promise;',
    '}',
    'export function destructured(): Promise<void> {',
    '  const { promise, resolve, reject } = Promise.withResolvers<void>();',
    '  resolve();',
    '  reject(new Error("stop"));',
    '  return promise;',
    '}',
    'export function escaping(): () => void {',
    '  const d = Promise.withResolvers<void>();',
    '  return d.resolve;',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('resolvers.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain(
    'const deferred = Promise.withResolvers<undefined>();'
  );
  expect(res.text).toContain('deferred.resolve(undefined);');
  expect(res.text).toContain('Promise.withResolvers<undefined>();');
  expect(res.text).toContain('resolve(undefined);');
  expect(res.text).toContain('const d = Promise.withResolvers<void>();');
  const again = transformAndTypecheck('resolvers.ts', res.text);
  expect(again.changed).toBe(false);
});

test('removes trailing default primitive type arguments on type references', () => {
  const code = [
    'type Box<A = unknown, B = string> = { readonly a: A; readonly b: B };',
    'export type One = Box<unknown, string>;',
    'export type Two = Box<number, string>;',
    'export type Keep = Box<string, number>;',
    '',
  ].join('\n');
  const res = transformAndTypecheck('targs.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('export type One = Box;');
  expect(res.text).toContain('export type Two = Box<number>;');
  expect(res.text).toContain('export type Keep = Box<string, number>;');
  const again = transformAndTypecheck('targs.ts', res.text);
  expect(again.changed).toBe(false);
});

test('removes redundant literal/const conversions while keeping nullable, property, and ambient conversions', () => {
  const code = [
    'declare const process: { readonly stdout: { readonly isTTY: true } };',
    'export function norm(row: { readonly rating: number }, maybe: string | undefined): string {',
    '  const s = "hi";',
    '  const n = 42;',
    '  const b = true;',
    '  const a = String(s);',
    '  const c = Number(n);',
    '  const d = Boolean(b);',
    '  const e = String(maybe);',
    '  const r = Number(row.rating);',
    '  const tty = Boolean(process.stdout.isTTY);',
    '  return `${a}:${String(c)}:${String(d)}:${e}:${String(r)}:${String(tty)}`;',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('conv.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('const a = s;');
  expect(res.text).toContain('const c = n;');
  expect(res.text).toContain('const d = b;');
  expect(res.text).toContain('const e = String(maybe);');
  expect(res.text).toContain('const r = Number(row.rating);');
  expect(res.text).toContain('const tty = Boolean(process.stdout.isTTY);');
  const again = transformAndTypecheck('conv.ts', res.text);
  expect(again.changed).toBe(false);
});

test('strips inferrable primitive annotations on parameter defaults and mutable fields while keeping generic callbacks', () => {
  const code = [
    'declare function defineAction<A extends readonly unknown[]>(cfg: { act: (s: number, ...args: A) => void }): (...args: A) => void;',
    'export const action = defineAction({ act: (_s, actor: string = "alice") => { void actor; } });',
    'export function run(flag: boolean = true, count: number = 0, label: string = "ok"): string {',
    '  return `${label}:${String(count)}:${String(flag)}`;',
    '}',
    'export class Counter {',
    '  value: number = 0;',
    '  readonly max: number = 10;',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('infer.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('actor: string = "alice"');
  expect(res.text).toContain(
    'export function run(flag = true, count = 0, label = "ok"): string'
  );
  expect(res.text).toContain('value = 0;');
  expect(res.text).toContain('readonly max: number = 10;');
  const again = transformAndTypecheck('infer.ts', res.text);
  expect(again.changed).toBe(false);
});

test('rewrites simple indexed array loops to for-of while skipping nullish-guarded loops', () => {
  const code = [
    'export function sum(items: readonly number[]): number {',
    '  let total = 0;',
    '  for (let i = 0; i < items.length; i++) {',
    '    const n = items[i];',
    '    total += n;',
    '  }',
    '  return total;',
    '}',
    'export function sumChecked(items: readonly number[]): number {',
    '  let total = 0;',
    '  for (let i = 0; i < items.length; i++) {',
    '    const n = items[i];',
    '    if (n === undefined) continue;',
    '    total += n;',
    '  }',
    '  return total;',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('forof.ts', code);
  expect(res.text).toContain('for (const n of items) {');
  expect(res.text).toContain('if (n === undefined) continue;');
  const again = transformAndTypecheck('forof.ts', res.text);
  expect(again.changed).toBe(false);
});

test('rewrites deprecated Zod v4 string validators to top-level helpers', () => {
  const code = [
    'declare const z: {',
    '  string(): { email(): unknown; url(): unknown; uuid(): unknown };',
    '  email(): unknown; url(): unknown; uuid(): unknown;',
    '};',
    'export const schema = { a: z.string().email(), b: z.string().url(), c: z.string().uuid() };',
    '',
  ].join('\n');
  const res = transformAndTypecheck('zod.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain(
    'export const schema = { a: z.email(), b: z.url(), c: z.uuid() };'
  );
  const again = transformAndTypecheck('zod.ts', res.text);
  expect(again.changed).toBe(false);
});

const ALIAS_DEFS_SRC = [
  'export type Query<P = unknown, R = string> = { readonly p: P; readonly r: R };',
  'export class Store<K, V = unknown> { get(k: K): V | undefined { void k; return undefined; } }',
  'export function make<A, B = unknown>(a: A): { readonly a: A; readonly b?: B } { return { a }; }',
  'export function pick<T = unknown>(x: T): T { return x; }',
  'export interface FakeMap<K, V = unknown> { get(k: K): V | undefined; }',
  'export interface FakeMapCtor { new <K, V>(): FakeMap<K, V>; }',
  'export declare const FakeMap: FakeMapCtor;',
  '',
].join('\n');

const ALIAS_USE_SRC = [
  'import { FakeMap, type Query, Store, make, pick } from "./defs";',
  'export type Q1 = Query<unknown, string>;',
  'export type Q2 = Query<number, string>;',
  'export const s = new Store<string, unknown>();',
  'export const m = make<number, unknown>(1);',
  'export const kept = pick<unknown>(1);',
  'export const fm = new FakeMap<string, unknown>();',
  '',
].join('\n');

const ALIAS_TS_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noEmit: true,
  noLib: true,
  types: [],
  skipLibCheck: true,
};

function runAliasFixture() {
  const cache = join(import.meta.dir, '../../../.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'refactor-strict-alias-'));
  try {
    const libPath = join(dir, 'mini-lib.d.ts');
    const typesPath = join(dir, 'defs.ts');
    const filePath = join(dir, 'use.ts');
    writeFileSync(libPath, MINI_LIB_DTS, 'utf8');
    writeFileSync(typesPath, ALIAS_DEFS_SRC, 'utf8');
    writeFileSync(filePath, ALIAS_USE_SRC, 'utf8');
    const rootNames = [libPath, typesPath, filePath];
    const program = ts.createProgram({ rootNames, options: ALIAS_TS_OPTIONS });
    const sf = program.getSourceFile(filePath);
    if (sf === undefined) throw new Error('missing use.ts');
    const first = refactorStrictTsExtraSourceFile(sf, program.getTypeChecker());
    writeFileSync(filePath, first.text, 'utf8');
    const check = ts.createProgram({ rootNames, options: ALIAS_TS_OPTIONS });
    const checkSf = check.getSourceFile(filePath);
    if (checkSf === undefined) throw new Error('missing use.ts');
    return {
      text: first.text,
      diagnostics: ts.getPreEmitDiagnostics(check),
      secondChanged: refactorStrictTsExtraSourceFile(
        checkSf,
        check.getTypeChecker()
      ).changed,
    };
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}

test('strips trailing default type args across imported aliases and call/new expressions', () => {
  const res = runAliasFixture();
  expect(res.text).toContain('export type Q1 = Query;');
  expect(res.text).toContain('export type Q2 = Query<number>;');
  expect(res.text).toContain('export const s = new Store<string>();');
  expect(res.text).toContain('export const m = make<number>(1);');
  expect(res.text).toContain('export const kept = pick<unknown>(1);');
  expect(res.text).toContain(
    'export const fm = new FakeMap<string, unknown>();'
  );
  expect(res.diagnostics).toEqual([]);
  expect(res.secondChanged).toBe(false);
});

test('rewrites return of void expression in void and async-void functions', () => {
  const code = [
    'declare function ping(): void;',
    'declare function ready(): boolean;',
    'export function trailing(): void {',
    '  return ping();',
    '}',
    'export function early(): void {',
    '  if (ready()) return ping();',
    '  ping();',
    '}',
    'export function braced(): void {',
    '  if (ready()) {',
    '    return ping();',
    '  }',
    '  ping();',
    '}',
    'export async function asyncVoid(): Promise<void> {',
    '  return ping();',
    '}',
    'export function valueReturn(): boolean {',
    '  return ready();',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('voidret.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain('export function trailing(): void {\n  ping();');
  expect(res.text).toContain('if (ready()) { ping(); return; }');
  expect(res.text).toContain('if (ready()) {\n    ping(); return;\n  }');
  expect(res.text).toContain(
    'export async function asyncVoid(): Promise<void> {\n  ping();'
  );
  expect(res.text).toContain('return ready();');
  const again = transformAndTypecheck('voidret.ts', res.text);
  expect(again.changed).toBe(false);
});

test('rewrites inline indexed array reads to for-of with fresh var and skips unsafe loops', () => {
  const code = [
    'declare function visit(x: number): void;',
    'export function inlineReads(items: readonly number[]): void {',
    '  for (let i = 0; i < items.length; i++) {',
    '    visit(items[i]);',
    '    visit(items[i]);',
    '  }',
    '}',
    'export function avoidShadow(items: readonly number[], item: number): void {',
    '  visit(item);',
    '  for (let i = 0; i < items.length; i++) {',
    '    visit(items[i]);',
    '  }',
    '}',
    'export function keepMutated(items: number[]): void {',
    '  for (let i = 0; i < items.length; i++) {',
    '    items[i] = 0;',
    '  }',
    '}',
    'export function keepGuarded(items: readonly (number | undefined)[]): void {',
    '  for (let i = 0; i < items.length; i++) {',
    '    if (items[i] !== undefined) visit(items[i]);',
    '  }',
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('inline-forof.ts', code);
  expect(res.text).toContain(
    'for (const item of items) {\n    visit(item);\n    visit(item);'
  );
  expect(res.text).toContain('for (const entry of items) {\n    visit(entry);');
  expect(res.text).toContain('items[i] = 0;');
  expect(res.text).toContain('if (items[i] !== undefined) visit(items[i]);');
  const again = transformAndTypecheck('inline-forof.ts', res.text);
  expect(again.changed).toBe(false);
});
