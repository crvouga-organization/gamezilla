// @io-wall-ok process clock

import { spawnSync } from 'node:child_process';
import type { Options } from './agent-output';
import { repositoryWorkspace } from './workspace-model';

const roots = [
  ...new Set(
    repositoryWorkspace().packages.map((p) => p.dir.split('/')[0] ?? '')
  ),
];
const pkg = 'product/games/pong/pong-shared';
const state = pkg + '/src/pong-state.ts';
const step = pkg + '/src/pong-step.ts';
const variant = pkg + '/src/pong-variant.ts';
const symbol = 'otherPongSide';
const test = ['bun', 'test', pkg + '/tests/pong-variant.test.ts'];
const diagnostic = ['node_modules/.bin/tsc', '--agent-bench-invalid'];
const cli = ['bun', 'platform/build/workspace-cli-harness/scripts/agent.ts'];
const tasks: readonly [string, string[], string[], string[]][] = [
  [
    'definition',
    [
      'rg',
      '-n',
      '-A2',
      'function ' + symbol,
      ...roots,
      '-g',
      '!agent-bench.ts',
    ],
    ['symbol', symbol],
    [symbol, 'return side'],
  ],
  [
    'module',
    ['rg', '-n', '^export', state],
    ['exports', state],
    ['PongSide', 'PongInput', 'initialPongState'],
  ],
  [
    'callers',
    ['rg', '-n', '-F', symbol + '(', ...roots, '-g', '!agent-bench.ts'],
    ['callers', symbol],
    ['pong-step.ts:143', 'pong-companion.tsx:22', 'pong-variant.ts:309'],
  ],
  [
    'bug',
    ['rg', '-n', '-A15', 'function winsPointTarget', variant],
    ['symbol', 'winsPointTarget', '--path', variant],
    ['deuce', 'suddenDeathTarget'],
  ],
  [
    'feature',
    ['rg', '-n', '-A32', 'function createPongStep', step],
    ['symbol', 'createPongStep', '--path', step],
    ['config.tickRate', 'advancePlaying'],
  ],
  [
    'refactor',
    ['rg', '-n', '-F', symbol, ...roots, '-g', '!agent-bench.ts'],
    ['refs', symbol],
    ['pong-step.ts:18', 'pong-status.tsx:53'],
  ],
  [
    'tests',
    ['rg', '-l', 'pong-state', '-g', '*.test.ts*', ...roots],
    ['tests', state, '--depth', '1'],
    ['pong-variant.test.ts', 'pong-geometry.test.ts'],
  ],
  ['diagnostic', diagnostic, ['run', '--', ...diagnostic], ['TS5023']],
  [
    'review',
    ['git', 'log', '-1', '--stat', '--oneline', 'HEAD', '--', pkg],
    [
      'run',
      '--',
      'git',
      'log',
      '-1',
      '--name-only',
      '--oneline',
      'HEAD',
      '--',
      pkg,
    ],
    ['pong-'],
  ],
  [
    'dependency',
    ['rg', '"zod"', pkg + '/package.json', 'package.json'],
    ['map', '--dep', 'zod', '--path', pkg, '--limit', '1'],
    ['zod', '^4.'],
  ],
  ['test-run', test, ['run', '--', ...test], ['pass']],
];

function measure(argv: string[], expected: string[], timeout: number) {
  const start = performance.now();
  const p = spawnSync(argv[0] ?? 'bun', argv.slice(1), {
    timeout,
    encoding: 'utf8',
  });
  const ms = Math.round(performance.now() - start);
  const output = [p.stderr, p.stdout].join('');
  const ok =
    !p.error &&
    p.status === (expected.includes('TS5023') ? 1 : 0) &&
    expected.every((word) => output.includes(word));
  return { ms, bytes: Buffer.byteLength(output), ok };
}
export function benchmark(o: Options) {
  const rows: string[] = [];
  let code = 0;
  let beforeBytes = 0;
  let afterBytes = 0;
  let beforeMs = 0;
  let afterMs = 0;
  for (const [name, before, after, expected] of tasks) {
    const a = measure(before, expected, o.timeout);
    const b = measure([...cli, ...after], expected, o.timeout);
    beforeBytes += a.bytes;
    afterBytes += b.bytes;
    beforeMs += a.ms;
    afterMs += b.ms;
    const ok = a.ok && b.ok;
    if (!ok) code = 1;
    rows.push(
      `${name} ${a.bytes}→${b.bytes} B ${a.ms}→${b.ms} ms ${ok ? 'ok' : 'FAIL ' + (a.ok ? 'agent' : 'baseline')}`
    );
  }
  rows.push(`total ${beforeBytes}→${afterBytes} B ${beforeMs}→${afterMs} ms`);
  return {
    rows,
    code,
    note: 'Before → agent, one local run per probe. Output markers and exits only.',
  };
}
