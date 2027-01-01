import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { traverse } from './agent-graph';
import { options, render, run } from './agent-output';
import { query } from './agent-query';
import {
  arrayOf,
  checked,
  isString,
  objectOf,
  optional,
  recordOf,
} from './checked-shape';
import { compareKnip, knipFindings } from './verify-knip';

isolateGitFixtures();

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
    'package.json':
      '{"name":"fixture","workspaces":["apps/*","product/*/*","platform/*/*"]}',
    'bun.lock': '{}',
    'tsconfig.base.json': '{}',
    'tsconfig.json':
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
  const cache = join(findWorkspaceRoot(import.meta.dir), '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'agent-'));
  const cwd = process.cwd();
  try {
    fixture(root);
    process.chdir(root);
    const ask = (...args: string[]) => {
      const o = options(args);
      return render(query(o), o);
    };
    expect(ask('stats')).toContain('3 parsed');
    expect(ask('stats')).toContain('0 parsed');
    expect(ask('signature', 'size')).toContain('n: number');
    const combined = ask('inspect', 'size');
    expect(combined).toContain('n: number');
    expect(combined).toContain('call Box.area');
    expect(combined).toContain('ref');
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
    process.chdir(cwd);
    removeTree(root, { whenLocked: 'leave' });
  }
}, 20000);

test('focused checks regenerate feature variants before testing a stale workspace', () => {
  const cache = join(findWorkspaceRoot(import.meta.dir), '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'agent-'));
  try {
    const ask = fixture(root);
    const dir = join(root, 'product/play/example');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: '@product/example',
        scripts: { 'generate:feature-variants': 'bun run generate.ts' },
      })
    );
    writeFileSync(join(dir, 'count'), '2');
    writeFileSync(join(dir, 'generate.ts'), "await Bun.write('count', '4')");
    writeFileSync(
      join(dir, 'fixture.test.ts'),
      "import {expect,test} from 'bun:test';test('variants', async () => expect(await Bun.file('count').text()).toBe('4'))"
    );
    ask('check', '--tests', '--path', 'product/play/example/fixture.test.ts');
    expect(readFileSync(join(dir, 'count'), 'utf8')).toBe('4');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('sessions are opt-in and omit queries, content and arguments', () => {
  const cache = join(findWorkspaceRoot(import.meta.dir), '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'agent-'));
  try {
    const ask = fixture(root);
    ask('symbol', 'size');
    const file = join(root, '.cache/agent-sessions/test.jsonl');
    expect(existsSync(file)).toBe(false);
    ask('symbol', 'size', '--session', 'test');
    ask('symbol', 'size', '--session', 'test', '--retry');
    const summary = ask(
      'metrics',
      '--session',
      'test',
      '--outcome',
      'success',
      '--input-tokens',
      '103',
      '--cached-tokens',
      '23',
      '--output-tokens',
      '16',
      '--cost-micros',
      '1000'
    );
    expect(summary).toContain('calls 2 retries 1');
    expect(summary).toContain('reported input-tokens 103');
    expect(ask('metrics')).toContain('cost micros per success 1000');
    expect(readFileSync(file, 'utf8')).not.toContain('size');
    expect(() => ask('metrics', '--session', '../abc')).toThrow();
    expect(() =>
      ask('metrics', '--session', 'test', '--outcome', 'failure')
    ).toThrow();
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}, 15000);

test('Knip reports every finding, including duplicates and relocated exports', () => {
  const issue = {
    file: 'a.ts',
    exports: [{ name: 'x', line: 4 }],
    files: [],
    types: [],
    cycles: [],
  };
  expect(knipFindings({ issues: [] })).toEqual([]);
  expect(knipFindings({ issues: [issue] })).toEqual(['a.ts exports x']);
  expect(
    knipFindings({
      issues: [
        { ...issue, file: 'dir\\b.ts' },
        { ...issue, exports: [{ name: 'x', line: 42 }] },
        issue,
        { ...issue, exports: [{ name: 'y' }] },
        { ...issue, exports: [], files: [{ name: 'a.ts' }] },
        {
          ...issue,
          exports: [],
          types: [{ name: 'T' }],
          cycles: [{ name: 'b.ts' }],
        },
      ],
    })
  ).toEqual([
    'a.ts cycles b.ts',
    'a.ts exports x',
    'a.ts exports x',
    'a.ts exports y',
    'a.ts files',
    'a.ts types T',
    'dir/b.ts exports x',
  ]);
});

test('Knip rejects replacement, relocation and duplicates at unchanged totals', () => {
  const issue = {
    file: 'a.ts',
    exports: [{ name: 'x', line: 4 }],
    files: [],
    types: [],
    cycles: [],
  };
  const before = compareKnip({ issues: [issue] }, []).current;
  const moved = { ...issue, file: 'b.ts' };
  expect(compareKnip({ issues: [moved] }, before).added).toEqual([
    'b.ts exports x',
  ]);
  expect(
    compareKnip({ issues: [{ ...issue, exports: [{ name: 'y' }] }] }, before)
      .added
  ).toEqual(['a.ts exports y']);
  expect(compareKnip({ issues: [issue, issue] }, before).added).toEqual(before);
  expect(
    compareKnip(
      { issues: [{ ...issue, exports: [{ name: 'x', line: 42 }] }] },
      before
    ).added
  ).toEqual([]);
  expect(() => compareKnip({}, before)).toThrow();
});

test('malformed Knip results cannot pass the unused-code gate', () => {
  const issue = { file: 'a.ts', exports: [], files: [], types: [], cycles: [] };
  for (const report of [
    {},
    { issues: [issue] },
    { issues: [null] },
    { issues: [{ ...issue, files: null }] },
    { issues: [{ ...issue, types: [{}] }] },
  ]) {
    expect(() => knipFindings(report)).toThrow();
  }
});

function knipSettings() {
  const value = JSON.parse(
    readFileSync(join(import.meta.dir, '../../../../package.json'), 'utf8')
  );
  return checked(
    objectOf({
      knip: objectOf({
        workspaces: recordOf(objectOf({ entry: optional(arrayOf(isString)) })),
      }),
    }),
    value,
    'workspace KNIP configuration'
  ).knip;
}

test('knip config skips executing review-harness vite config when HeroUI Pro is absent', () => {
  expect(knipSettings()).toMatchObject({
    workspaces: {
      'apps/review-console': {
        vite: false,
        entry: ['src/main.tsx', 'vite.config.mts', 'types/*.d.ts'],
      },
    },
  });
});

test('knip config registers standalone drill, preload, fixture and step entries', () => {
  const config = knipSettings();
  expect(config.workspaces).toMatchObject({
    'apps/api': {
      entry: [
        'tests/cold-options-fast-path.fixture.ts',
        'tests/cold-pubsub-game-plugins.fixture.ts',
        'tests/cold-readiness-fast-path.fixture.ts',
        'tests/cold-save-game-plugins.fixture.ts',
        'tests/worker-cron-bootstrap.fixture.ts',
      ],
    },
    'apps/stack': {
      entry: expect.arrayContaining([
        'tests/steps/index.ts',
        'tests/steps/release-index.ts',
      ]),
    },
    'product/friends/friends-harness': {
      entry: [
        'tests/dmn/*.binding.ts',
        'tests/steps/index.ts',
        'tests/steps/*.steps.ts',
        'tests/dmn/index.ts',
      ],
    },
    'product/play/game-puzzle-shared': {
      entry: ['tests/native-rating-drill.ts'],
    },
    'product/developer-tools/test-world-harness': {
      entry: [
        'scripts/critical-preload.ts',
        'scripts/critical-coverage-inventory.ts',
        'scripts/model-replays.ts',
        'scripts/prepare-spec.ts',
      ],
    },
    'product/app-shell/app-shell-server': {
      entry: [
        'scripts/install-delivery.ts',
        'tests/native-delivery.ts',
        'tests/native-index-deadline.ts',
      ],
    },
    'platform/observability/observability-shared': {
      entry: ['tests/span-without-disposal.fixture.ts'],
    },
    'platform/db/db-schema-postgres-server': {
      entry: ['tests/native-postgres-drill.ts'],
    },
  });
});

test('every configured workspace entry matches files on disk', () => {
  const root = join(import.meta.dir, '../../../..');
  const config = knipSettings();
  for (const [workspace, settings] of Object.entries(config.workspaces)) {
    for (const entry of settings.entry ?? []) {
      const pattern = new Bun.Glob(`${workspace}/${entry}`);
      expect(
        pattern.scanSync({ cwd: root }).next().done,
        `${workspace}/${entry}`
      ).toBe(false);
    }
  }
});

function gitAt(cwd: string, ...args: string[]) {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd }
  );
}

test('scope reports only local issue commits affecting this owner', () => {
  const cache = join(findWorkspaceRoot(import.meta.dir), '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'agent-'));
  try {
    const ask = fixture(root);
    const game = 'product/play/game';
    const shared = 'platform/db/shared';
    for (const dir of [game, shared]) {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(
        join(root, dir, 'package.json'),
        JSON.stringify({
          name: `@${dir.split('/')[0]}/${dir.split('/').at(-1)}`,
          dependencies:
            dir === game ? { '@platform/shared': 'workspace:*' } : {},
        })
      );
    }
    gitAt(root, 'add', '.');
    gitAt(root, 'commit', '-qm', 'base');
    const change = (branch: string, dir: string) => {
      const checkout = join(root, '.cache', branch);
      gitAt(root, 'worktree', 'add', '-q', '-b', branch, checkout);
      writeFileSync(join(checkout, dir, 'a.ts'), 'export const x=1');
      gitAt(checkout, 'add', '.');
      gitAt(checkout, 'commit', '-qm', 'change');
      writeFileSync(join(checkout, shared, 'private.txt'), 'uncommitted');
    };
    change('fix/issue-17', game);
    change('t3/fix-issue-23-private', shared);
    const summary = ask('scope', '--path', shared + '/package.json');
    expect(summary).toContain('Possible overlap #23');
    expect(summary).not.toContain('#17');
    expect(summary).not.toContain('private');
    expect(summary).not.toContain(root);
    expect(summary).toContain('Declared consumers 1\nproduct/play/game');
    expect(ask('scope', '--path', game)).toContain('Possible overlap #17');
    expect(() => ask('scope', '--path', 'a.ts')).toThrow('Use scope');
    gitAt(root, 'checkout', '-q', '--orphan', 'unrelated');
    gitAt(root, 'commit', '-qm', 'other history');
    expect(ask('scope', '--path', game)).toContain('overlap scan incomplete');
    writeFileSync(join(root, game, 'package.json'), '{');
    expect(() => ask('scope', '--path', shared)).toThrow();
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}, 20000);
