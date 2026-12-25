import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import ts from 'typescript';
import { refactorStrictTsSourceFile } from './refactor-strict-ts';

const MINIMAL_LIB = [
  'interface Boolean {}',
  'interface Function {}',
  'interface CallableFunction extends Function {}',
  'interface NewableFunction extends Function {}',
  'interface IArguments {}',
  'interface Number {}',
  'interface Object {}',
  'interface RegExp {}',
  'interface String { readonly length: number }',
  'interface Array<T> { readonly length: number; [n: number]: T }',
  'type Record<K extends keyof any, T> = { [P in K]: T };',
  'declare function String(value?: unknown): string;',
  'interface Error { name: string; message: string }',
  'declare const Error: { new (message?: string): Error };',
  'interface PromiseLike<T> { then<TResult1 = T>(onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null): PromiseLike<TResult1> }',
  'interface Promise<T> extends PromiseLike<T> {}',
  'declare const Promise: { resolve(): Promise<void>; resolve<T>(value: T | PromiseLike<T>): Promise<T> };',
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
  const cache = join(findWorkspaceRoot(import.meta.dir), '.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'refactor-strict-'));
  try {
    const libPath = join(dir, 'ambient.d.ts');
    const filePath = join(dir, fileName);
    writeFileSync(libPath, MINIMAL_LIB, 'utf8');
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
    };
    const rootNames = [libPath, filePath];
    const program = ts.createProgram({ rootNames, options });
    const sf = program.getSourceFile(filePath);
    if (sf === undefined) throw new Error('missing source file');
    const first = refactorStrictTsSourceFile(sf, program.getTypeChecker());
    writeFileSync(filePath, first.text, 'utf8');
    const checkProgram = ts.createProgram({
      rootNames,
      options,
      oldProgram: program,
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

test('rewrites require-await safely for Promise-returning functions and skips throw/try bodies', () => {
  const code = [
    'export async function pureValue(x: number): Promise<number> {',
    '  return x + 1;',
    '}',
    'export async function voidFn(): Promise<void> {',
    '  void 0;',
    '}',
    'export const arrow = async (x: number) => x + 1;',
    'export async function throwsFn(): Promise<number> {',
    "  throw new Error('boom');",
    '}',
    '',
  ].join('\n');
  const res = transformAndTypecheck('await.ts', code);
  expect(res.diagnostics).toEqual([]);
  expect(res.text).toContain(
    'export function pureValue(x: number): Promise<number>'
  );
  expect(res.text).toContain('return Promise.resolve(x + 1);');
  expect(res.text).toContain('export function voidFn(): Promise<void>');
  expect(res.text).toContain(
    'export const arrow = (x: number) => Promise.resolve(x + 1);'
  );
  expect(res.text).toContain(
    'export async function throwsFn(): Promise<number>'
  );
  const again = transformAndTypecheck('await.ts', res.text);
  expect(again.changed).toBe(false);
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

test('skips void-returning expressions so require-await never emits Promise.resolve(voidExpr)', () => {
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
  expect(res.changed).toBe(false);
  expect(res.text).toBe(code);
});
