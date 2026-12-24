// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import planDocument from './plan-document.json';
import type { Registry } from './registry';

export const oldTool = 'libs/fixture-cli';
export const newTool = 'platform/build/cli';
const oldPackage = 'pkgs/x';
export const newPackage = 'product/games/demo/y';
export const projectRoot = ['..', '..'].join('/');
const roots: string[] = [];
export function removeFixtures(): void {
  for (const root of roots.splice(0)) removeTree(root);
}

export function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'reorg-'));
  roots.push(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const write = (path: string, content: string) => {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const run = (...args: string[]) => {
    const result = Bun.spawnSync(
      [
        process.execPath,
        'run',
        'reorg',
        ...args,
        '--no-install',
        '--no-generate',
        '--no-format',
      ],
      { cwd: root }
    );
    return {
      code: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  };
  git('init', '-q');
  const registry = demoRegistry();
  const registryPath = oldTool + '/reorg/registry.json';
  write(registryPath, JSON.stringify(registry));
  installEngine(root, write);
  writeProject(write);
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
  write('pkgs/x/notes.txt', '@pkgs/x');
  write('pkgs/x/dist/keep', 'ignored');
  return { root, git, write, read, run, registry, registryPath };
}

function demoRegistry(): Registry {
  return {
    packages: [
      {
        oldPath: oldPackage,
        oldName: '@pkgs/x',
        newName: 'y',
        tier: 'product',
        game: 'demo',
        context: 'games',
      },
      {
        oldPath: oldTool,
        oldName: '@libs/fixture-cli',
        newName: 'cli',
        tier: 'platform',
        context: 'build',
      },
    ],
    apps: [
      { oldPath: 'apps/old-demo', oldName: '@apps/old-demo', newName: 'demo' },
    ],
    contexts: [
      {
        id: 'demo',
        test: 'Runs the demo.',
        tier: 'product',
        game: true,
        specsFrom: 'specs/demo',
      },
    ],
    specFiles: [
      { from: 'specs/root.yaml', to: 'product/example/specs/root.yaml' },
    ],
    removeAfterMove: ['pkgs/tsconfig.json'],
  };
}

type WriteFile = (path: string, content: string) => void;
function installEngine(root: string, write: WriteFile) {
  write(
    oldTool + '/reorg/text-edits/example.json',
    JSON.stringify([
      {
        file: 'guide.md',
        find: 'special',
        replace: '@pkgs/x pkgs/x',
        count: 2,
      },
    ])
  );
  for (const name of readdirSync(import.meta.dirname))
    if (/(?<!\.test|-fixture)\.ts$|^plan-document\.json$/.test(name))
      write(
        oldTool + '/reorg/' + name,
        readFileSync(join(import.meta.dirname, name), 'utf8')
      );
  for (const name of ['argument-batches', 'checked-shape'])
    write(
      oldTool + '/scripts/' + name + '.ts',
      readFileSync(
        join(import.meta.dirname, '../scripts', name + '.ts'),
        'utf8'
      )
    );
  for (const name of ['rename-plan', 'naming-rules'])
    write(
      oldTool + '/naming/' + name + '.ts',
      readFileSync(join(import.meta.dirname, '../naming', name + '.ts'), 'utf8')
    );
  symlinkSync(
    join(import.meta.dirname, '../node_modules'),
    join(root, 'node_modules'),
    'dir'
  );
  write('.gitignore', 'node_modules\n.cache\ndist\n');
}

function writeProject(write: WriteFile) {
  write(
    'package.json',
    JSON.stringify({
      workspaces: ['apps/*', 'libs/*', 'pkgs/*'],
      scripts: { reorg: 'bun run libs/fixture-cli/reorg/reorg.ts' },
    })
  );
  write('tsconfig.json', '{}');
  write('pkgs/tsconfig.json', '{}');
  write(
    'pkgs/x/package.json',
    JSON.stringify({
      name: '@pkgs/x',
      category: 'isomorphic',
      scripts: {
        lint: 'bun ../../libs/fixture-cli/lint.ts && cd ' + projectRoot,
      },
    })
  );
  write(
    'pkgs/x/src/index.ts',
    "import './local'; import '../../../libs/fixture-cli/lint';"
  );
  write('pkgs/x/src/local.ts', 'export {};');
  write(
    'pkgs/x/tsconfig.json',
    JSON.stringify({ extends: projectRoot + '/tsconfig.json' })
  );
  write('libs/fixture-cli/lint.ts', "import '../../pkgs/x/src';");
  write(
    'apps/old-demo/main.ts',
    "import '@pkgs/x/sub'; import '@pkgs/x-extra'; import '@libs/fixture-cli';"
  );
  write('specs/demo/one.feature', 'See ../../apps/old-demo/main.ts');
  write('specs/root.yaml', 'folder: specs/demo');
  write(
    'guide.md',
    '@pkgs/x#test @apps/old-demo pkgs/x/src pkgs/x_extra spkgs/x (specs/root.yaml)\nspecial special\n@libs/${x} libs/*'
  );
  write(planDocument.path, '@pkgs/x');
  write('bun.lock', '@pkgs/x');
  write('binary', '@pkgs/x\0');
  write(
    'libs/fixture-cli/command.ts',
    "'bun ./pkgs/x/src/local.ts ./absent.ts'"
  );
  write('ignores.json', '["!pkgs/x/gen/**", "!!pkgs/x/.cache"]');
}
