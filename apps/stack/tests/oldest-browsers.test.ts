import { afterAll, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

const ROOT = resolve(import.meta.dir, '../../..');
const UI = 'platform/ui/ui-client/src';
const DATABASE = 'platform/sql/sql-client-sqlite-web-client/src';

const SHIPPED = [
  'platform/std/ts-reset-shared/src/ts-reset.ts',
  `${UI}/css-modules.d.ts`,
  `${UI}/lingui-augmentation.ts`,
  'product/app-shell/app-root-shared/src/vite-env.d.ts',
  'apps/stack/src/main.tsx',
  'apps/stack/src/boot.ts',
  'apps/client/src/main.tsx',
  `${DATABASE}/db-host-shared-worker.ts`,
  `${DATABASE}/sqlite-worker-entry.ts`,
];

const NOT_EVERY_BROWSER_HAS = `
interface Uint8ArrayConstructor {
  readonly fromBase64?: (text: string) => Uint8Array<ArrayBuffer>;
}
declare const Bun:
  | {
      readonly CryptoHasher: new (algorithm: string) => {
        update(data: Uint8Array | string): { digest(as: 'hex'): string };
        digest(as: 'hex'): string;
      };
    }
  | undefined;
`;

const TOO_NEW = [
  'export const attempt = Promise.try(() => 1);',
  'export const both = new Set([1]).union(new Set([2]));',
  'export const doubled = [1].values().map((one) => one * 2);',
  "export const bytes = Uint8Array.fromBase64('AA==');",
];

const made: string[] = [];
afterAll(async () => {
  for (const folder of made) await removeTree(folder);
});

async function complaintsOfTheOldestBrowsers() {
  const folder = await mkdtemp(join(tmpdir(), 'oldest-browsers-'));
  made.push(folder);
  await writeFile(join(folder, 'missing.d.ts'), NOT_EVERY_BROWSER_HAS);
  await writeFile(join(folder, 'too-new.ts'), TOO_NEW.join('\n'));
  await writeFile(
    join(folder, 'tsconfig.json'),
    JSON.stringify({
      extends: join(ROOT, 'tsconfig.json'),
      include: [],
      files: [
        './missing.d.ts',
        './too-new.ts',
        ...SHIPPED.map((file) => join(ROOT, file)),
      ],
      compilerOptions: {
        types: [],
        lib: ['ES2024', 'ESNext.Disposable', 'DOM', 'DOM.Iterable'],
        noPropertyAccessFromIndexSignature: false,
      },
    })
  );
  const compiler = Bun.spawn(
    [join(ROOT, 'node_modules/.bin/tsc'), '--noEmit', '-p', folder],
    { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' }
  );
  const told = await new Response(compiler.stdout).text();
  await compiler.exited;
  const complaints = told.trim().split('\n');
  const lineOf = (complaint: string) =>
    /too-new\.ts\((\d+),/.exec(complaint)?.[1];
  return {
    tooNew: new Set(complaints.flatMap((one) => lineOf(one) ?? [])),
    shipped: complaints.filter((one) => lineOf(one) === undefined),
  };
}

test('the app uses nothing that a supported browser lacks without asking for it first', async () => {
  const { tooNew, shipped } = await complaintsOfTheOldestBrowsers();
  expect(shipped).toEqual([]);
  expect(tooNew.size).toBe(TOO_NEW.length);
}, 120_000);
