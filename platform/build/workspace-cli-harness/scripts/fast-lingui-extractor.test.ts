import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  createFastLinguiExtractor,
  type LinguiExtractor,
} from '../catalog/fast-lingui-extractor';
import { readTurboTasks } from './turbo-config';

const ROOT = join(import.meta.dirname, '../../../..');
const SAMPLE_CTX = {
  linguiConfig: {
    rootDir: '/repo',
    sourceLocale: 'en',
    macro: { jsxPackage: ['@platform/lingui-solid-client/macro'] },
  },
};

function stubExtractor() {
  let calls = 0;
  const inner: LinguiExtractor = {
    match: (filename) => filename.endsWith('.tsx'),
    extract(filename, code, onMessage) {
      calls += 1;
      onMessage({ id: `${filename}:${String(code.length)}`, message: code });
    },
  };
  return { inner, calls: () => calls };
}

test('fast Lingui extractor skips non-Lingui files without invoking Babel', async () => {
  const stub = stubExtractor();
  const extractor = createFastLinguiExtractor(stub.inner, undefined);
  const plain: unknown[] = [];
  await extractor.extract(
    '/repo/product/play/a/src/plain.tsx',
    'export const Plain = () => <div>hello</div>;',
    (msg) => plain.push(msg),
    SAMPLE_CTX
  );
  expect(plain).toEqual([]);
  expect(stub.calls()).toBe(0);
});

test('fast Lingui extraction sees Solid JSX macro imports without a generic marker', async () => {
  const stub = stubExtractor();
  const extractor = createFastLinguiExtractor(stub.inner, undefined);
  await extractor.extract(
    '/repo/product/play/a/src/summary.tsx',
    "import { Plural } from '@platform/lingui-solid-client/macro';\nexport const Summary = () => <Plural value={1} one='# win' other='# wins' />;",
    () => {},
    SAMPLE_CTX
  );
  expect(stub.calls()).toBe(1);
});

test('fast Lingui extractor caches messages per file and invalidates on edits', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'fast-lingui-extract-'));
  try {
    const stub = stubExtractor();
    const extractor = createFastLinguiExtractor(stub.inner, cacheDir);
    const run = async (code: string) => {
      const out: unknown[] = [];
      await extractor.extract(
        '/repo/product/play/a/src/play.tsx',
        code,
        (msg) => out.push(msg),
        SAMPLE_CTX
      );
      return out;
    };
    const v1 =
      "import { t } from '@lingui/core/macro';\nexport const label = t`Play`;";
    const first = await run(v1);
    expect(first).toHaveLength(1);
    expect(stub.calls()).toBe(1);
    expect(readdirSync(cacheDir)).toHaveLength(1);

    expect(await run(v1)).toEqual(first);
    expect(stub.calls()).toBe(1);

    const v2 =
      "import { t } from '@lingui/core/macro';\nexport const label = t`Start game`;";
    expect(await run(v2)).not.toEqual(first);
    expect(stub.calls()).toBe(2);
    expect(readdirSync(cacheDir)).toHaveLength(1);
  } finally {
    removeTree(cacheDir);
  }
});

test('setup action persists Lingui extraction cache inside setup-generation and Turbo passes it through', () => {
  const setup = readFileSync(
    join(ROOT, '.github/actions/setup/action.yml'),
    'utf8'
  );
  expect(setup).toContain(
    'LINGUI_EXTRACT_CACHE_DIR: .cache/setup-generation/lingui-extract'
  );
  const task = readTurboTasks(ROOT)['//#task:i18n:compile'];
  expect(task?.inputs).toContain(
    'platform/build/workspace-cli-harness/catalog/fast-lingui-extractor.ts'
  );
  expect(task?.passThroughEnv).toContain('LINGUI_EXTRACT_CACHE_DIR');
});
