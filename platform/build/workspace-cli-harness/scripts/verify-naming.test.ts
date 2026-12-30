import { describe, expect, test } from 'bun:test';

import {
  convertPath,
  convertSegment,
  findMarkdownLocationViolations,
  findNamingViolations,
  toKebab,
  toScreaming,
} from '../naming/naming-rules';
import { mapPath, planRenames } from '../naming/rename-plan';
import {
  buildRewriteContext,
  rewriteReferences,
} from '../naming/rewrite-references';
import {
  rulesFromManifests,
  rulesFromTsconfigPaths,
} from '../naming/workspace-resolver';

test('only the published audit links use lower-case report filenames', () => {
  expect(convertPath('docs/audits/bdd/REMEDIATION_PLAN.md')).toBe(
    'docs/audits/bdd/remediation-plan.md'
  );
  expect(convertPath('docs/audits/bdd/summary.md')).toBe(
    'docs/audits/bdd/summary.md'
  );
  expect(convertPath('docs/audits/bdd/other.md')).toBe(
    'docs/audits/bdd/OTHER.md'
  );
  expect(convertPath('docs/summary.md')).toBe('docs/SUMMARY.md');
});

describe('naming rules', () => {
  test.each([
    ['src/foo-bar.ts', true],
    ['src/foo-bar.test.ts', true],
    ['src/assets.d.ts', true],
    ['src/foo.harness.test.ts', true],
    ['img/icon@2x.png', true],
    ['.github/workflows/verify-pr.yml', true],
    ['.gitignore', true],
    ['.env.local', true],
    ['docs/GOAL.md', true],
    ['platform/db/x/README.md', true],
    ['.agents/commands/git-sync.md', false],
    ['apps/x/Dockerfile', true],
    [
      'apps/client/android/app/src/androidTest/java/app/product/mobile/NumberlinkDragTest.java',
      true,
    ],
    [
      'apps/client/android/app/src/test/java/app/product/mobile/StoreBillingPluginTest.java',
      true,
    ],
    ['apps/client/android/app/src/test/java/Bad/Foo.java', false],
    ['apps/client/android/app/src/test/java/app/Foo.ts', false],
    ['apps/client/android/app/src/androidTest/Foo.ts', false],
    ['src/androidTest/Foo.java', false],
    ['src/fooBar.ts', false],
    ['src/foo_bar.ts', false],
    ['src/Foo.ts', false],
    ['src/foo.TS', false],
    // regression: competitor-research-uppercase-extensions
    ['docs/captures/barricade-clip.PNG', false],
    ['src/_internal/a.ts', false],
    ['docs/goal.md', false],
    ['docs/Low-End.md', false],
    ['.agents/commands/PR_READY.md', true],
    ['sounds/marimba a3 80.m4a', false],
    ['platform/std/clock-shared-swift/Package.swift', true],
    ['platform/std/clock-shared-swift/Package.resolved', true],
    ['apps/a-swift/Info.plist', true],
    ['apps/a-swift/apple-client.xcodeproj/project.pbxproj', true],
    ['apps/a-swift/assets.xcassets/app-icon.appiconset/Contents.json', true],
    ['apps/a-swift/src/root-view.swift', true],
    ['apps/a-swift/AppleClient.xcodeproj/project.pbxproj', false],
    ['apps/a-swift/src/RootView.swift', false],
    ['apps/a-swift/src/Contents.json', false],
    ['apps/a-swift/src/my.xcodeproj.d/a.ts', false],
  ])('%s → ok=%p', (path, ok) => {
    expect(findNamingViolations([path]).length === 0).toBe(ok);
  });
});

describe('markdown location', () => {
  test.each([
    ['docs/GOAL.md', true],
    ['docs/audits/bdd/summary.md', true],
    ['platform/db/x/docs/NOTES.md', true],
    ['product/games/pong/pong-shared/specs/notes.md', true],
    ['README.md', true],
    ['platform/db/x/README.md', true],
    ['LICENSE.md', true],
    ['AGENTS.md', true],
    ['CONTRIBUTING.md', true],
    ['SECURITY.md', true],
    ['THIRD_PARTY_NOTICES.md', true],
    ['CHANGELOG.md', true],
    ['.agents/skills/workspace-change/SKILL.md', true],
    ['.github/pull_request_template.md', true],
    ['.github/ISSUE_TEMPLATE/bug.md', true],
    ['.github/PULL_REQUEST_TEMPLATE/main.md', true],
    ['.github/notes.md', false],
    ['NOTES.md', false],
    ['GUIDE.mdx', false],
    ['GUIDE.MD', false],
    ['GUIDE.markdown', false],
    ['docs/GUIDE.mdx', true],
    ['platform/db/x/NOTES.md', false],
    ['apps/client/src/GUIDE.md', false],
    ['product/games/pong/PLAN.md', false],
    ['.agents/skills/workspace-change/extra.md', false],
  ])('%s → allowed=%p', (path, allowed) => {
    expect(findMarkdownLocationViolations([path]).length === 0).toBe(allowed);
  });

  test('suggests the nearest docs/ tree for a stray file', () => {
    expect(findMarkdownLocationViolations(['platform/db/x/NOTES.md'])).toEqual([
      {
        path: 'platform/db/x/NOTES.md',
        suggested: 'platform/db/x/docs/NOTES.md',
      },
    ]);
    expect(findMarkdownLocationViolations(['NOTES.md'])).toEqual([
      { path: 'NOTES.md', suggested: 'docs/NOTES.md' },
    ]);
  });
});

describe('naming converters', () => {
  test('converters', () => {
    expect(toKebab('impactBell_heavy_000')).toBe('impact-bell-heavy-000');
    expect(toKebab('marimba a3 80')).toBe('marimba-a3-80');
    expect(toKebab('_internal')).toBe('internal');
    expect(toKebab('HTMLParser')).toBe('html-parser');
    expect(toScreaming('chess.com-puzzle-play-dialog')).toBe(
      'CHESS_COM_PUZZLE_PLAY_DIALOG'
    );
    expect(toScreaming('low-end-android-perf')).toBe('LOW_END_ANDROID_PERF');
  });

  test('segment conversion keeps extensions, dots and density suffixes', () => {
    expect(convertSegment('ui_unlock.mp3', 'file', 'a/ui_unlock.mp3')).toBe(
      'ui-unlock.mp3'
    );
    expect(convertSegment('Logo@2x.PNG', 'file', 'a/Logo@2x.PNG')).toBe(
      'logo@2x.png'
    );
    expect(convertSegment('chess.com-x.md', 'file', 'a/chess.com-x.md')).toBe(
      'CHESS_COM_X.md'
    );
    expect(convertSegment('.My_Dir', 'dir', '.My_Dir')).toBe('.my-dir');
    expect(convertPath('Audio/impactBell_heavy_000.ogg')).toBe(
      'audio/impact-bell-heavy-000.ogg'
    );
  });

  test('each directory is reported once', () => {
    const v = findNamingViolations(['a/_internal/x.ts', 'a/_internal/y.ts']);
    expect(v).toEqual([
      { path: 'a/_internal', kind: 'dir', suggested: 'internal' },
    ]);
  });
});

describe('naming classifier cost', () => {
  const LOADED_MACHINE_TIMEOUT_MS = 60_000;
  const MIN_SAMPLE_CPU_MS = 100;
  const MAX_SAMPLE_PASSES = 100_000;

  test(
    'classifier cost stays linear in the number of paths',
    () => {
      const makePaths = (count: number): string[] =>
        Array.from(
          { length: count },
          (_, i) => `platform/db/p${i % 90}/src/d${i % 300}/file-${i}.test.ts`
        );
      const perPathMs = (count: number): number => {
        const paths = makePaths(count);
        const started = process.cpuUsage();
        let passes = 0;
        let spentMs = 0;
        for (let pass = 0; pass < MAX_SAMPLE_PASSES; pass++) {
          findNamingViolations(paths);
          passes += 1;
          const spent = process.cpuUsage(started);
          spentMs = (spent.user + spent.system) / 1000;
          if (spentMs >= MIN_SAMPLE_CPU_MS) break;
        }
        return spentMs / (count * passes);
      };

      perPathMs(2_000);
      let small = Number.POSITIVE_INFINITY;
      let large = Number.POSITIVE_INFINITY;
      for (let round = 0; round < 7; round++) {
        small = Math.min(small, perPathMs(2_000));
        large = Math.min(large, perPathMs(20_000));
      }
      expect(large / small).toBeLessThan(4);
    },
    LOADED_MACHINE_TIMEOUT_MS
  );
});

describe('rename plan', () => {
  test('expands directories and detects collisions', () => {
    const plan = planRenames([
      'a/_internal/x.ts',
      'a/_internal/y.ts',
      'a/ok.ts',
    ]);
    expect([...plan.files]).toEqual([
      ['a/_internal/x.ts', 'a/internal/x.ts'],
      ['a/_internal/y.ts', 'a/internal/y.ts'],
    ]);
    expect(plan.dirs.get('a/_internal')).toBe('a/internal');
    expect(mapPath(plan, 'a/_internal/z/deep.ts')).toBe('a/internal/z/deep.ts');
    expect(plan.collisions).toEqual([]);
    expect(
      planRenames(['a/foo_bar.ts', 'a/foo-bar.ts']).collisions.length
    ).toBe(1);
    expect(planRenames(['a/fooBar.ts', 'a/foo_bar.ts']).collisions.length).toBe(
      1
    );
  });

  test('case-only renames are allowed', () => {
    const plan = planRenames(['docs/goal.md']);
    expect(plan.files.get('docs/goal.md')).toBe('docs/GOAL.md');
    expect(plan.collisions).toEqual([]);
  });

  test('prefix scoping', () => {
    const plan = planRenames(['a/foo_bar.ts', 'b/foo_bar.ts'], ['a']);
    expect([...plan.files.keys()]).toEqual(['a/foo_bar.ts']);
  });
});

const FIXTURE: Record<string, string> = {
  'package.json': '{ "scripts": { "g": "bun run tools/verify_goal.ts" } }',
  'turbo.json':
    '{ "inputs": ["docs/goal.md", "platform/db/a/src/_internal/**"] }',
  'depcruise.cjs':
    "to: { path: '^platform/db/a/src/(shared|client)/_internal/' }",
  'tools/verify_goal.ts': "const GOAL = 'docs/goal.md';",
  'docs/goal.md': '# Goal\nSee [run](../platform/db/a/README.md).',
  'README.md': 'Read [the goal](docs/goal.md) and `docs/goal.md`.',
  'platform/db/a/package.json':
    '{ "name": "@platform/a", "exports": { "./shared/*": "./src/shared/*.ts" } }',
  'platform/db/a/README.md': 'Goal: [goal](../../docs/goal.md).',
  'platform/db/a/src/_internal/clock.ts':
    "import { ui } from '../assets_x';\nexport const c = 1;",
  'platform/db/a/src/_internal/index.ts':
    "export * from './clock';\nexport * from '../shared/foo_bar';",
  'platform/db/a/src/assets_x/index.ts':
    "export const ui = new URL('./ui_unlock.mp3', import.meta.url);",
  'platform/db/a/src/assets_x/ui_unlock.mp3': '',
  'platform/db/a/src/shared/foo_bar.ts': 'export const x = 1;',
  'platform/db/a/src/client/use.ts': [
    "import { c } from '../_internal/clock';",
    "import * as i from '../_internal';",
    "import { x } from '@platform/a/shared/foo_bar';",
    "import { y } from '@platform/a/shared/keep';",
    '// run._internal stays; so does prose about foo_bar.',
  ].join('\n'),
  'platform/db/a/src/shared/keep.ts': 'export const y = 1;',
};

function rewriteFixture(): {
  out: Record<string, string>;
  manual: string[];
  heuristic: string[];
} {
  const paths = Object.keys(FIXTURE);
  const plan = planRenames(paths);
  const aliases = [
    ...rulesFromTsconfigPaths({}),
    ...rulesFromManifests([
      {
        dir: 'platform/db/a',
        name: '@platform/a',
        exports: { './shared/*': './src/shared/*.ts' },
      },
    ]),
  ];
  const ctx = buildRewriteContext(plan, paths, aliases);
  const out: Record<string, string> = {};
  const manual: string[] = [];
  const heuristic: string[] = [];
  for (const [path, text] of Object.entries(FIXTURE)) {
    const result = rewriteReferences(ctx, path, text);
    out[mapPath(plan, path)] = result.text;
    manual.push(...result.manual.map((f) => `${f.file}:${f.token}`));
    heuristic.push(...result.heuristic.map((f) => `${f.file}:${f.token}`));
  }
  return { out, manual, heuristic };
}

const FIXTURE_REWRITE = rewriteFixture();

describe('reference rewriting', () => {
  const { out, heuristic } = FIXTURE_REWRITE;

  test('relative imports (extensionless, index, dir) follow the move', () => {
    expect(out['platform/db/a/src/client/use.ts']).toContain(
      "from '../internal/clock'"
    );
    expect(out['platform/db/a/src/client/use.ts']).toContain(
      "from '../internal'"
    );
    expect(out['platform/db/a/src/internal/clock.ts']).toContain(
      "from '../assets-x'"
    );
    expect(out['platform/db/a/src/internal/index.ts']).toContain(
      "from '../shared/foo-bar'"
    );
  });

  test('workspace alias imports', () => {
    expect(out['platform/db/a/src/client/use.ts']).toContain(
      "from '@platform/a/shared/foo-bar'"
    );
    expect(out['platform/db/a/src/client/use.ts']).toContain(
      "from '@platform/a/shared/keep'"
    );
  });

  test('asset URLs, config paths, globs and scripts', () => {
    expect(out['platform/db/a/src/assets-x/index.ts']).toContain(
      "new URL('./ui-unlock.mp3'"
    );
    expect(out['turbo.json']).toBe(
      '{ "inputs": ["docs/GOAL.md", "platform/db/a/src/internal/**"] }'
    );
    expect(out['package.json']).toContain('bun run tools/verify-goal.ts');
    expect(out['tools/verify-goal.ts']).toBe("const GOAL = 'docs/GOAL.md';");
  });

  test('markdown links from and to moved docs', () => {
    expect(out['README.md']).toBe(
      'Read [the goal](docs/GOAL.md) and `docs/GOAL.md`.'
    );
    expect(out['platform/db/a/README.md']).toBe(
      'Goal: [goal](../../docs/GOAL.md).'
    );
    expect(out['docs/GOAL.md']).toContain('[run](../platform/db/a/README.md)');
  });

  test('regex-shaped dir references use the path-shaped heuristic and are reported', () => {
    expect(out['depcruise.cjs']).toBe(
      "to: { path: '^platform/db/a/src/(shared|client)/internal/' }"
    );
    expect(heuristic).toContain('depcruise.cjs:/_internal/');
  });
});

describe('reference rewriting exclusions', () => {
  const { out, manual } = FIXTURE_REWRITE;

  test('bare identifiers and prose words are never touched', () => {
    expect(out['platform/db/a/src/client/use.ts']).toContain(
      'run._internal stays; so does prose about foo_bar.'
    );
    expect(manual).toEqual([]);
  });

  test('paths into an external tree that shares a renamed dir name are left alone', () => {
    const paths = [
      'product/play/x/kenney_impact/Audio/hit.ogg',
      'scripts/map.ts',
    ];
    const ctx = buildRewriteContext(planRenames(paths), paths, []);
    const text =
      "src: 'kenney_ui/Audio/click_001.ogg', own: 'kenney_impact/Audio/hit.ogg'";
    const result = rewriteReferences(ctx, 'scripts/map.ts', text);
    expect(result.text).toBe(
      "src: 'kenney_ui/Audio/click_001.ogg', own: 'kenney-impact/audio/hit.ogg'"
    );
  });

  test('regex-escaped paths keep their escaping', () => {
    const paths = ['llm.md', '.gitleaks.toml'];
    const ctx = buildRewriteContext(planRenames(paths), paths, []);
    const text = "paths = ['''(?:^|/)llm\\.md$''']";
    expect(rewriteReferences(ctx, '.gitleaks.toml', text).text).toBe(
      "paths = ['''(?:^|/)LLM\\.md$''']"
    );
  });

  test('ambiguous path mentions are reported, not guessed', () => {
    const paths = ['a/foo_bar.ts', 'b/foo_bar.ts', 'c.md'];
    const ctx = buildRewriteContext(planRenames(paths, ['a']), paths, []);
    const result = rewriteReferences(
      ctx,
      'c.md',
      'see x/foo_bar.ts and [a](a/foo_bar.ts)'
    );
    expect(result.text).toBe('see x/foo_bar.ts and [a](a/foo-bar.ts)');
    expect(result.manual.map((f) => f.token)).toEqual(['x/foo_bar.ts']);
  });
});
