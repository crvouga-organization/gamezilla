import { expect, test } from 'bun:test';
import {
  type FootprintFacts,
  type FootprintPolicy,
  footprintViolations,
  staleExceptions,
} from './technology-footprint';

const policy: FootprintPolicy = {
  limits: { installedPackageMegabytes: 20 },
  sourceExceptions: { 'platform/db/a/probe.c': 'macOS only' },
  tools: { bun: 'runtime' },
  databaseClients: { pg: 'Postgres' },
  tofuProviders: { 'cloudflare/cloudflare': 'platform' },
  workerBindings: { assets: 'static files' },
  heavyPackages: { 'ffmpeg-static': 'video', '@biomejs/cli-*': 'lint' },
};

const clean: FootprintFacts = {
  files: [
    'platform/db/a/src/index.ts',
    'platform/db/a/probe.c',
    '.agents/skills/x/run.py',
  ],
  miseTools: ['bun'],
  workflows: [{ path: '.github/workflows/a.yml', text: 'run: bun test' }],
  tofuSources: ['cloudflare/cloudflare'],
  workerTables: [{ path: 'apps/a/wrangler.toml', table: 'assets' }],
  dependencies: [{ dir: 'apps/a', names: ['pg', 'solid-js'] }],
  installedMegabytes: new Map([
    ['ffmpeg-static', 76],
    ['@biomejs/cli-linux-x64', 63],
    ['solid-js', 1],
  ]),
};

test('the current shape of the stack passes', () => {
  expect(footprintViolations(clean, policy)).toEqual([]);
});

test('a new language, package manager or container file is refused', () => {
  const found = footprintViolations(
    {
      ...clean,
      files: [
        'product/play/x/tool.py',
        'platform/db/y/Cargo.toml',
        'apps/z/Dockerfile',
      ],
    },
    policy
  );
  expect(found).toHaveLength(3);
  expect(found[0]).toContain('product/play/x/tool.py');
  expect(found[1]).toContain('Cargo.toml');
});

test('a new tool, provider, binding or database client needs a policy entry', () => {
  const found = footprintViolations(
    {
      ...clean,
      miseTools: ['bun', 'go'],
      tofuSources: ['cloudflare/cloudflare', 'aws/aws'],
      workerTables: [{ path: 'apps/a/wrangler.toml', table: 'kv_namespaces' }],
      dependencies: [{ dir: 'apps/a', names: ['redis', 'pg'] }],
    },
    policy
  );
  expect(found.map((line) => line.split(' ')[0])).toEqual([
    'mise.toml:',
    'OpenTofu',
    'apps/a/wrangler.toml:',
    'apps/a/package.json:',
  ]);
});

test('workflows run Bun scripts, not another runtime', () => {
  const found = footprintViolations(
    {
      ...clean,
      workflows: [
        {
          path: '.github/workflows/a.yml',
          text: 'run: bun test\nrun: python3 x.py\nenv: MISE_DISABLE_TOOLS=pipx:graphifyy',
        },
      ],
    },
    policy
  );
  expect(found).toEqual([
    '.github/workflows/a.yml:2: "python3" is another runtime or package manager. Workflows run Bun scripts and the tools pinned in mise.toml.',
  ]);
});

test('an installed package over the budget needs a reason', () => {
  const found = footprintViolations(
    {
      ...clean,
      installedMegabytes: new Map([['onnxruntime-node', 287]]),
    },
    policy
  );
  expect(found).toHaveLength(1);
  expect(found[0]).toContain('onnxruntime-node installs 287 MB');
});

test('entries for things that no longer exist are reported', () => {
  const stale = staleExceptions({ ...clean, files: [], miseTools: [] }, policy);
  expect(stale).toEqual([
    'sourceExceptions: "platform/db/a/probe.c" no longer exists; remove the entry.',
    'tools: "bun" is no longer in mise.toml; remove the entry.',
  ]);
});

test('mobile test cache paths are data and standalone Gradle commands still fail', () => {
  const path = '.github/workflows/verify-mobile-tests.yml';
  const text =
    '~/.gradle/caches\n**/gradle-wrapper.properties\nrun: gradle build';
  expect(
    footprintViolations({ ...clean, workflows: [{ path, text }] }, policy)
  ).toEqual([
    path +
      ':3: "gradle" is another runtime or package manager. Workflows run Bun scripts and the tools pinned in mise.toml.',
  ]);
});
