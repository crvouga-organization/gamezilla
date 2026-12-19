import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { traverse } from './agent-graph';
import { options, render, run } from './agent-output';

test('bounded UTF8 pages preserve rows and expose the next offset', () => {
  const rows = ['🌍'.repeat(20), 'a'.repeat(150), 'b'];
  const first = render({ rows }, options(['map', '--json', '--bytes', '256']));
  expect(Buffer.byteLength(first)).toBeLessThanOrEqual(256);
  expect(JSON.parse(first)).toMatchObject({ total: 3, rows: [rows[0]] });
  expect(first).toContain('--offset 1');
  expect(
    render({ rows }, options(['map', '--offset', '1', '--limit', '1']))
  ).toContain(rows[1] ?? 'missing');
  expect(() => options(['map', '--depth', '-1'])).toThrow();
  expect(() => options(['map', '--limit', 'NaN'])).toThrow();
  expect(() => options(['run', '--json', '--raw'])).toThrow();
});

test('failure status, warnings and diagnostic lines survive filtering', () => {
  const r = run(
    [
      'bun',
      '-e',
      `console.log("(pass) one");console.warn("warning: deprecated");console.error("a.ts(4,2): error TS2322: bad");process.exit(7)`,
    ],
    options(['run'])
  );
  expect(r.code).toBe(7);
  expect(r.rows).toEqual([
    'warning: deprecated',
    'a.ts(4,2): error TS2322: bad',
  ]);
  expect(r.note).toContain('omitted');
});

test('graph breadth first search handles cycles and depth', () => {
  const edges = new Map([
    ['a', ['b', 'c']],
    ['b', ['a', 'd']],
    ['c', ['d']],
  ]);
  expect([...traverse(edges, 'a', 1)]).toEqual([
    ['a', 0],
    ['b', 1],
    ['c', 1],
  ]);
  expect(traverse(edges, 'a', 3).get('d')).toBe(2);
});

function fixture(root: string) {
  execFileSync('git', ['init', '-q'], { cwd: root });
  const files = {
    '.gitignore': '.cache/',
    '.ignore': '*.generated.*',
    'package.json': '{"name":"fixture"}',
    'bun.lock': '{}',
    'tsconfig.json': '{}',
    'tsconfig.base.json': '{}',
    'tsconfig.paths.json':
      '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","noLib":true,"types":[]}}',
    'a.ts':
      'export interface Shape { area():number }\nexport function size(n:number){return n}',
    'b.ts':
      "import {size as measure,type Shape} from './a'; export class Box implements Shape {area(){return measure(1)}}",
    'c.test.ts': "import './b'",
    'd.generated.ts': "import './a'",
  };
  for (const [file, text] of Object.entries(files))
    writeFileSync(join(root, file), text);
  return (...args: string[]) => {
    const p = spawnSync('bun', [join(import.meta.dir, 'agent.ts'), ...args], {
      cwd: root,
      encoding: 'utf8',
    });
    if (p.status !== 0) throw new Error(p.stderr + p.stdout);
    return p.stdout;
  };
}

test('local language service resolves aliases and invalidates edits, config and malformed caches', () => {
  const cache = join(import.meta.dir, '../../../.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'agent-'));
  try {
    const ask = fixture(root);
    expect(ask('stats')).toContain('3 parsed');
    expect(ask('stats')).toContain('0 parsed');
    expect(ask('signature', 'size')).toContain('n: number');
    expect(ask('callers', 'size')).toContain('Box.area');
    expect(ask('refs', 'size')).toContain('b.ts:1');
    expect(ask('implementations', 'Shape')).toContain('b.ts:1');
    expect(ask('symbol', 'Box.area')).toContain('return measure(1)');
    expect(ask('tests', 'a.ts')).toContain('c.test.ts');
    expect(ask('impact', 'a.ts', '--depth', '1')).toContain('Depth truncated');
    writeFileSync(join(root, 'b.ts'), 'export const standalone=1;');
    expect(ask('stats')).toContain('1 parsed');
    expect(ask('tests', 'a.ts')).not.toContain('c.test.ts');
    writeFileSync(join(root, 'tsconfig.json'), '{"include":[]}');
    expect(ask('stats')).toContain('3 parsed');
    writeFileSync(join(root, '.cache/agent-imports.json'), '{');
    expect(ask('stats')).toContain('3 parsed');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}, 20000);
