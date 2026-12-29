import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { workspaceExportsResolver } from '@platform/vite-exports-server/workspace';
import { build } from 'vite';

const FILES: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({ name: 'root', workspaces: ['pkgs/*'] }),
  'pkgs/limits/package.json': JSON.stringify({
    name: '@fixture/limits',
    sideEffects: false,
    exports: { './*': './src/*.ts' },
  }),
  'pkgs/limits/src/checks.ts':
    "if (globalThis.batch > 128) throw new Error('batch is above its limit');\nexport const names = ['batch'];\n",
  'pkgs/look/package.json': JSON.stringify({
    name: '@fixture/look',
    sideEffects: ['**/*.css'],
    exports: { './*': './src/*.ts' },
  }),
  'pkgs/look/src/fonts.ts': "import './face.css';\n",
  'pkgs/look/src/face.css': '@font-face{font-family:Fixture;src:local(serif)}',
  'main.ts':
    "import '@fixture/limits/checks';\nimport '@fixture/look/fonts';\nglobalThis.started = true;\n",
};

async function builtFiles(root: string): Promise<string> {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [workspaceExportsResolver({ repoRoot: root })],
    build: { write: false, rollupOptions: { input: join(root, 'main.ts') } },
  });
  const outputs = Array.isArray(result) ? result : [result];
  return outputs
    .flatMap((output) => ('output' in output ? output.output : []))
    .map((file) => (file.type === 'chunk' ? file.code : String(file.source)))
    .join('\n');
}

test('a workspace file imported by package name only for its effects stays in the build', async () => {
  const root = mkdtempSync(join(tmpdir(), 'effect-imports-'));
  try {
    for (const [path, source] of Object.entries(FILES)) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, source);
    }
    const built = await builtFiles(root);
    expect(built).toContain('started');
    expect(built).toContain('batch is above its limit');
    expect(built).toContain('@font-face');
  } finally {
    await removeTree(root, { whenLocked: 'leave' });
  }
});
