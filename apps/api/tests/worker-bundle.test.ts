import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

const PACKAGE_DIR = join(import.meta.dirname, '..');
const ZOD_TRANSLATION = /\/zod\/v4\/locales\/(?!index\.)([\w-]+)\.js$/;

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) throw new Error('unexpected metafile shape');
  return value;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function shippedInputs(metafile: unknown): readonly string[] {
  return Object.values(record(record(metafile)['outputs']))
    .flatMap((output) => Object.entries(record(record(output)['inputs'])))
    .filter(([, input]) => record(input)['bytesInOutput'] !== 0)
    .map(([path]) => path);
}

type DeployedWorker = {
  readonly modules: readonly string[];
  readonly code: string;
};

function shippedCode(outDir: string): string {
  return readdirSync(outDir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(join(outDir, name), 'utf8'))
    .join('\n');
}

function deployedWorker(): DeployedWorker {
  const cache = join(PACKAGE_DIR, '.cache');
  mkdirSync(cache, { recursive: true });
  const outDir = mkdtempSync(join(cache, 'worker-bundle-'));
  try {
    const metafile = join(outDir, 'meta.json');
    const run = spawnSync(
      join(PACKAGE_DIR, 'node_modules/.bin/wrangler'),
      [
        'deploy',
        '--dry-run',
        '--name=bundle-check',
        `--outdir=${outDir}`,
        `--metafile=${metafile}`,
      ],
      {
        cwd: PACKAGE_DIR,
        encoding: 'utf8',
        env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
      }
    );
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    return {
      modules: shippedInputs(JSON.parse(readFileSync(metafile, 'utf8'))),
      code: shippedCode(outDir),
    };
  } finally {
    removeTree(outDir);
  }
}

// regression: cold-api-opening-loads-every-zod-translation
// regression: cold-api-bundle-loads-infra-tfvars-and-eager-lexicon
test('the Wrangler bundle a cold API Worker loads has no zod translation but English and no infra tfvars', () => {
  const { modules: bundled } = deployedWorker();
  const translations = bundled.flatMap((path) => {
    const match = ZOD_TRANSLATION.exec(path);
    return match?.[1] === undefined ? [] : [match[1]];
  });

  expect(bundled.some((path) => path.includes('/zod/v4/core/'))).toBe(true);
  expect(translations).toEqual(['en']);
  expect(
    bundled.filter(
      (path) =>
        path.includes('product/infrastructure/infra-shared/') ||
        path.endsWith('.tfvars.json')
    )
  ).toEqual([]);
}, 60_000);

// regression: worker-asks-for-a-redirect-mode-its-runtime-refuses
test('the deployed API Worker asks for no redirect mode that its runtime refuses', () => {
  const { code } = deployedWorker();

  expect(code).toContain('lichess.org/api/games/user/');
  expect(code).not.toMatch(/redirect: ?["'`]error["'`]/);
}, 60_000);
