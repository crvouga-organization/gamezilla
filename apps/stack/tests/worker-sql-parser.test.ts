import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { splitWorkerModules } from '../scripts/split-worker';

const PACKAGE_DIR = join(import.meta.dir, '..');
const REPO_ROOT = join(PACKAGE_DIR, '../..');
const OUT_DIR = join(PACKAGE_DIR, '.cache/worker-sql-parser');
const NUMBERS = [
  '0',
  '007',
  '-42',
  '+42',
  '12.50',
  '9007199254740990',
  '9007199254740991',
  '9007199254740992',
  '9007199254740993',
  '-9007199254740990',
  '-9007199254740993',
  '9007199254740993.5',
  '123456789012345678901234567890',
];

type SqlParser = {
  astify(text: string, options: { readonly database: string }): unknown;
};

type SqlParserModule = {
  readonly default: { readonly Parser: new () => SqlParser };
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isSqlParserModule(value: unknown): value is SqlParserModule {
  return (
    isRecord(value) &&
    isRecord(value['default']) &&
    typeof value['default']['Parser'] === 'function'
  );
}

async function numbersReadBy(file: string): Promise<readonly unknown[]> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  if (!isSqlParserModule(loaded)) throw new Error(`no SQL parser in ${file}`);
  const parser = new loaded.default.Parser();
  return NUMBERS.map((number) =>
    parser.astify(`SELECT ${number} AS amount`, { database: 'PostgreSQL' })
  );
}

test('the SQL parser in the worker reads numbers as its package does', async () => {
  const packaged = Bun.resolveSync(
    'node-sql-parser/build/postgresql',
    join(REPO_ROOT, 'platform/sync-engine/sync-engine-shared')
  );
  const metafile = await splitWorkerModules({
    entry: packaged,
    outdir: OUT_DIR,
    absWorkingDir: REPO_ROOT,
  });
  const inputs = Object.values(metafile.outputs).flatMap((output) =>
    Object.keys(output.inputs)
  );

  expect(inputs.filter((path) => path.endsWith('BigInteger.js'))).toEqual([]);
  expect(await numbersReadBy(join(OUT_DIR, 'worker.js'))).toEqual(
    await numbersReadBy(packaged)
  );
}, 60_000);
