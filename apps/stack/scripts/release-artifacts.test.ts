import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { slashPath } from '@platform/os-shared/slash-path';
import { assertProperty } from '@platform/property-shared/assert-property';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import fc from 'fast-check';
import { isJsonRecord, stringsOf } from './json-shape';
import { preparedConfiguredReleaseEnv } from './release';
import {
  prepareReleasePublic,
  releaseArtifacts,
  removeReleaseArtifacts,
  writeReleaseStubs,
} from './release-artifacts';
import { materializeComponent } from './release-components';
import { inputKey } from './release-inputs';
import { parseReleasePart } from './release-selection';

const REPO_ROOT = resolve(import.meta.dir, '../../..');

// regression: release-partition-artifact-race
test('preparing part 1/3 preserves part 0/3 game-session and sokoban stubs', () => {
  const packageDir = mkdtempSync(join(tmpdir(), 'release-partitions-'));
  const first = releaseArtifacts(packageDir, parseReleasePart(['--part=0/3']));
  const second = releaseArtifacts(packageDir, parseReleasePart(['--part=1/3']));
  try {
    writeReleaseStubs(
      packageDir,
      [
        join(REPO_ROOT, 'product/journeys/specs/game-session.feature'),
        join(REPO_ROOT, 'product/journeys/specs/sokoban-packs.feature'),
      ],
      first
    );
    const files = [
      'journeys-game-session.feature.test.ts',
      'journeys-sokoban-packs.feature.test.ts',
    ].map((name) => join(first.stubDir, name));
    const before = files.map((file) => readFileSync(file, 'utf8'));
    writeReleaseStubs(
      packageDir,
      [join(REPO_ROOT, 'product/journeys/specs/numberlink-packs.feature')],
      second
    );
    expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(before);
    removeReleaseArtifacts(second, false);
    expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(before);
  } finally {
    removeTree(packageDir, { whenLocked: 'leave' });
  }
});

function putFile(path: string, content: string): void {
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, content);
}

test('every partition preserves sibling bundles, reports, assets and evidence during preparation and cleanup', () => {
  const pair = fc.integer({ min: 2, max: 12 }).chain((parts) =>
    fc
      .tuple(
        fc.integer({ min: 0, max: parts - 1 }),
        fc.integer({ min: 1, max: parts - 1 })
      )
      .map(
        ([part, offset]) =>
          [
            { part, parts },
            { part: (part + offset) % parts, parts },
          ] as const
      )
  );
  assertProperty(
    'release partitions own disjoint mutable artifacts',
    fc.property(pair, ([first, second]) => {
      const packageDir = mkdtempSync(join(tmpdir(), 'release-ownership-'));
      const survivor = releaseArtifacts(packageDir, first);
      const finishing = releaseArtifacts(packageDir, second);
      try {
        const paths = Object.entries(survivor)
          .filter(([key]) => key !== 'scratchDir')
          .map(([, dir]) => join(dir, 'still-in-use'));
        for (const file of paths) putFile(file, file);
        putFile(join(packageDir, 'public/favicon.ico'), 'static');
        prepareReleasePublic(packageDir, finishing);
        writeReleaseStubs(
          packageDir,
          [join(REPO_ROOT, 'product/journeys/specs/game-session.feature')],
          finishing
        );
        removeReleaseArtifacts(finishing, false);
        expect(paths.map((file) => readFileSync(file, 'utf8'))).toEqual(paths);
      } finally {
        removeTree(packageDir, { whenLocked: 'leave' });
      }
    })
  );
});

test('the unpartitioned run owns separate files and nightly keeps only its reports and evidence', () => {
  const packageDir = mkdtempSync(join(tmpdir(), 'release-all-'));
  const all = releaseArtifacts(packageDir, null);
  const first = releaseArtifacts(packageDir, { part: 0, parts: 3 });
  try {
    for (const dirs of [all, first]) {
      for (const dir of [dirs.distDir, dirs.reportDir, dirs.evidenceDir])
        putFile(join(dir, 'result'), dir);
    }
    removeReleaseArtifacts(all, true);
    for (const dir of [
      all.reportDir,
      all.evidenceDir,
      first.distDir,
      first.reportDir,
      first.evidenceDir,
    ])
      expect(readFileSync(join(dir, 'result'), 'utf8')).toBe(dir);
    expect(() => readFileSync(join(all.distDir, 'result'))).toThrow('ENOENT');
  } finally {
    removeTree(packageDir, { whenLocked: 'leave' });
  }
});

test('private public inputs preserve static files and regenerate SQLite assets', () => {
  const packageDir = mkdtempSync(join(tmpdir(), 'release-public-'));
  const dirs = releaseArtifacts(packageDir, { part: 0, parts: 3 });
  const staticFiles = ['favicon.ico', 'icons/app.svg', 'generated/other.json'];
  const generated = [
    'sql-workers/db-host-shared-worker.js',
    'generated/sqlite-wasm/sqlite3.wasm',
  ];
  try {
    for (const file of [...staticFiles, ...generated])
      putFile(join(packageDir, 'public', file), file);
    putFile(join(dirs.publicDir, 'stale'), 'previous run');
    prepareReleasePublic(packageDir, dirs);
    for (const file of staticFiles)
      expect(readFileSync(join(dirs.publicDir, file), 'utf8')).toBe(file);
    for (const file of [...generated, 'stale'])
      expect(() => readFileSync(join(dirs.publicDir, file))).toThrow('ENOENT');
  } finally {
    removeTree(packageDir, { whenLocked: 'leave' });
  }
});

function turboOutputsOf(packageDir: string, task: string): readonly string[] {
  const turbo: unknown = JSON.parse(
    readFileSync(join(packageDir, 'turbo.json'), 'utf8')
  );
  const tasks = isJsonRecord(turbo) ? turbo['tasks'] : undefined;
  const entry = isJsonRecord(tasks) ? tasks[task] : undefined;
  return isJsonRecord(entry) ? stringsOf(entry['outputs']) : [];
}

test('Turbo owns exactly each release task’s report and browser evidence roots', () => {
  const packageDir = resolve(import.meta.dir, '..');
  for (const part of [null, 0, 1, 2]) {
    const dirs = releaseArtifacts(
      packageDir,
      part === null ? null : { part, parts: 3 }
    );
    const task = `test:release-journeys${part === null ? '' : `:${part}`}`;
    expect(turboOutputsOf(packageDir, task)).toEqual(
      [dirs.reportDir, dirs.evidenceDir].map(
        (dir) => `${slashPath(relative(packageDir, dir))}/**`
      )
    );
  }
});

test('preparedConfiguredReleaseEnv validates prepared configured identity and skips unprepared or fixture runs', () => {
  expect(preparedConfiguredReleaseEnv({})).toBeNull();
  expect(
    preparedConfiguredReleaseEnv({
      PRODUCT_IDENTITY_PREPARED: 'configured',
      PRODUCT_IDENTITY_MODE: 'fixture',
    })
  ).toBeNull();
  expect(() =>
    preparedConfiguredReleaseEnv({
      PRODUCT_IDENTITY_PREPARED: 'configured',
      PRODUCT_IDENTITY_MODE: 'configured',
    })
  ).toThrow('PRODUCT_IDENTITY_JSON is required');
  const configured = preparedConfiguredReleaseEnv({
    PRODUCT_IDENTITY_PREPARED: 'configured',
    PRODUCT_IDENTITY_MODE: 'configured',
    PRODUCT_IDENTITY_JSON: JSON.stringify(PRODUCT),
    DATABASE_URL: 'postgres://fixture:fixture@localhost/db',
  });
  expect(configured).toMatchObject({
    PRODUCT_IDENTITY_PREPARED: 'configured',
    PRODUCT_IDENTITY_MODE: 'configured',
    DATABASE_URL: 'postgres://fixture:fixture@localhost/db',
  });
});

test('web and API keys use complete desired inputs across skipped intermediate pushes', () => {
  const web = 'a\tproduct/app-shell/app-root-client/src/home.ts';
  const server = 'b\tapps/api/src/request.ts';
  const shared = 'c\tproduct/play/game-session-shared/src/schema.ts';
  const versions = (paths: string[], env: NodeJS.ProcessEnv = {}) => ({
    web: inputKey('web', paths, env),
    api: inputKey('api', paths, env),
  });
  const base = versions([web, server, shared]);
  const webOnly = versions(['x' + web, server, shared]);
  const apiOnly = versions([web, 'y' + server, shared]);
  expect(webOnly.api).toBe(base.api);
  expect(webOnly.web).not.toBe(base.web);
  expect(apiOnly.web).toBe(base.web);
  expect(apiOnly.api).not.toBe(base.api);
  expect(versions(['x' + web, 'y' + server, shared])).toEqual({
    web: webOnly.web,
    api: apiOnly.api,
  });
  expect(
    versions([web, server, shared, 'd\tdocs/design.md'], {
      VITE_COMMIT_HASH: 'latest',
    })
  ).toEqual(base);
  const revised = versions([web, server, 'z' + shared]);
  expect(revised.web).not.toBe(base.web);
  expect(revised.api).not.toBe(base.api);
  expect(
    versions([web, server, shared], { VITE_API_URL: 'other' }).web
  ).not.toBe(base.web);
});

test.each(['web', 'api'] as const)(
  '%s is independently reusable after a superseded build and untrusted bytes are discarded',
  async (part) => {
    const dir = mkdtempSync(join(tmpdir(), 'release-component-'));
    const store = new ObjectStoreImplInMemory();
    const entry = part === 'api' ? 'worker.js' : 'index.html';
    const built = 'a'.repeat(40);
    const next = 'b'.repeat(40);
    let builds = 0;
    const options = {
      dir,
      part,
      store,
      input: 'd'.repeat(64),
      secret: 'fixture',
      warn: () => {},
      build: async () => {
        builds++;
        putFile(join(dir, entry), 'source');
        putFile(join(dir, 'chunks/a.js'), 'asset');
      },
    };
    try {
      const first = await materializeComponent({ ...options, commit: built });
      await first.publish();
      putFile(join(dir, 'chunks/a.js'), 'stale');
      const second = await materializeComponent({ ...options, commit: next });
      expect(second.reused).toBe(true);
      expect(second.commit).toBe(built);
      expect(readFileSync(join(dir, 'chunks/a.js'), 'utf8')).toBe('asset');
      expect(builds).toBe(1);
      const changed = await materializeComponent({
        ...options,
        secret: 'changed',
        commit: next,
      });
      await changed.publish();
      expect(changed.reused).toBe(false);
      expect(builds).toBe(2);
    } finally {
      removeTree(dir);
    }
  }
);

test('incomplete asset publication cannot be reused as a complete web component', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-publication-'));
  const store = new ObjectStoreImplInMemory();
  const component = {
    dir,
    store,
    input: 'd'.repeat(64),
    secret: 'fixture',
    part: 'web' as const,
    commit: 'a'.repeat(40),
    warn: () => {},
    build: async () => {
      putFile(join(dir, 'index.html'), 'source');
    },
  };
  try {
    const first = await materializeComponent({
      ...component,
      publish: async () => {
        throw new Error('unavailable');
      },
    });
    await expect(first.publish()).rejects.toThrow('unavailable');
    const retry = await materializeComponent(component);
    await retry.publish();
    expect(retry.reused).toBe(false);
  } finally {
    removeTree(dir);
  }
});
