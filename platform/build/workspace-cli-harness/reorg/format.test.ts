import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { repositoryRoot } from './repository';
import { isolateGitFixtures } from './test-git';

isolateGitFixtures();

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

const CONFIG = {
  root: true,
  formatter: { indentStyle: 'space' },
  javascript: { formatter: { quoteStyle: 'single' } },
  linter: { enabled: true, rules: { suspicious: { noDebugger: 'error' } } },
  plugins: ['./missing.grit'],
};
const UNFORMATTED = 'export const committed = "left alone"';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'reorg-format-'));
  roots.push(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  const write = (path: string, content: string) =>
    writeFileSync(join(root, path), content);
  symlinkSync(
    join(repositoryRoot(import.meta.dirname), 'node_modules'),
    join(root, 'node_modules'),
    'dir'
  );
  write('.gitignore', 'node_modules\n');
  write('biome.json', `${JSON.stringify(CONFIG, null, 2)}\n`);
  write('committed.ts', UNFORMATTED);
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    'commit',
    '-qm',
    'fixture'
  );
  const run = () => {
    const { CI: _, ...env } = process.env;
    const { exitCode, stdout, stderr } = Bun.spawnSync(
      [process.execPath, join(import.meta.dirname, 'format.ts')],
      { cwd: root, env }
    );
    return {
      code: exitCode,
      stdout: stdout.toString(),
      stderr: stderr.toString(),
    };
  };
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  return { root, git, write, read, run };
}

test('formats changed files as the repository lint expects, without its lint rules', () => {
  const { root, git, write, read, run } = fixture();
  write('staged.ts', 'import { b } from "./b"\nimport { a } from "./a"\na(b)');
  write('package.json', '{"version":"1.0.0","name":"demo"}');
  git('add', '.');
  write('untracked.ts', 'debugger');
  const { code, stdout, stderr } = run();
  expect(code, stderr).toBe(0);
  expect(stdout).toContain('formatted 3 files in');
  expect(read('staged.ts')).toBe(
    "import { a } from './a';\nimport { b } from './b';\n\na(b);\n"
  );
  expect(read('package.json')).toBe(
    '{\n  "name": "demo",\n  "version": "1.0.0"\n}\n'
  );
  expect(read('untracked.ts')).toBe('debugger;\n');
  expect(read('committed.ts')).toBe(UNFORMATTED);
  expect(readdirSync(root).filter((name) => name.includes('scope'))).toEqual(
    []
  );
});

test('names the failing files, formats the others and exits non-zero', () => {
  const { write, read, run } = fixture();
  write('broken.ts', 'const = ;');
  write('sound.ts', 'export const sound = "yes"');
  const { code, stdout, stderr } = run();
  expect(code).toBe(1);
  expect(stdout).toContain('1 failed batches');
  expect(stderr).toContain('[reorg] biome failed (exit 1) on 2 files');
  expect(stderr).toContain('broken.ts');
  expect(read('sound.ts')).toBe("export const sound = 'yes';\n");
});
