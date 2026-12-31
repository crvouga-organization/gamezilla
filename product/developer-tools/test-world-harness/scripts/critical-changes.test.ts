import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { temporaryGitDirectory } from '@platform/fs-server/isolated-git';
import { removeTree } from '@platform/fs-server/remove-tree';
import { createCoverageMap } from 'istanbul-lib-coverage';
import { changedFiles, collectChanged } from './critical-changes';
import { criticalInstrumenter } from './critical-instrumenter';

const OLD = 'old/src/price.ts';
const NEW = 'new/place/src/price.ts';
const SOURCE = Array.from(
  { length: 12 },
  (_, i) => `export const step${String(i)} = ${String(i)};\n`
).join('');

function gitIn(cwd: string, ...args: readonly string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args],
    { cwd, encoding: 'utf8' }
  );
}

type Repository = {
  readonly write: (path: string, text: string) => void;
  readonly move: (from: string, to: string) => void;
  readonly copy: (from: string, to: string) => void;
  readonly configure: (key: string, value: string) => void;
  readonly changedStatements: (
    path: string,
    renameLimit?: number
  ) => readonly number[];
};

function statementLines(
  root: string,
  path: string,
  lines: Set<number> | undefined
) {
  const instrumenter = criticalInstrumenter();
  instrumenter.instrumentSync(readFileSync(join(root, path), 'utf8'), path);
  const map = createCoverageMap();
  map.addFileCoverage(instrumenter.lastFileCoverage());
  const misses: string[] = [];
  const [, total] = collectChanged(map.fileCoverageFor(path), lines, misses);
  expect(misses).toHaveLength(total);
  return misses.map((miss) => Number(miss.split('#')[1]));
}

function repository(root: string): Repository {
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  return {
    write,
    move: (from, to) => {
      mkdirSync(dirname(join(root, to)), { recursive: true });
      renameSync(join(root, from), join(root, to));
    },
    copy: (from, to) => cpSync(join(root, from), join(root, to)),
    configure: (key, value) => gitIn(root, 'config', key, value),
    changedStatements: (path, renameLimit) => {
      gitIn(root, 'add', '--all');
      gitIn(root, 'commit', '--quiet', '--no-verify', '-m', 'head');
      const lines = changedFiles('HEAD^..HEAD', {
        cwd: root,
        ...(renameLimit === undefined ? {} : { renameLimit }),
      })(path);
      return statementLines(root, path, lines);
    },
  };
}

function inRepository(
  files: Readonly<Record<string, string>>,
  check: (repo: Repository) => void
): void {
  using fixture = temporaryGitDirectory(process.env);
  const { root } = fixture;
  const repo = repository(root);
  gitIn(root, 'init', '--quiet');
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  gitIn(root, 'add', '--all');
  gitIn(root, 'commit', '--quiet', '--no-verify', '-m', 'base');
  check(repo);
}

const ALL = Array.from({ length: 12 }, (_, i) => i + 1);

test('a coverage fixture leaves the caller’s Git index alone', () => {
  const parent = mkdtempSync(join(tmpdir(), 'coverage-parent-'));
  const index = join(parent, 'caller.index');
  const previous = process.env['GIT_INDEX_FILE'];
  try {
    process.env['GIT_INDEX_FILE'] = index;
    inRepository({ [OLD]: SOURCE }, (repo) => {
      repo.move(OLD, NEW);
      expect(repo.changedStatements(NEW)).toEqual([]);
    });
    expect(process.env['GIT_INDEX_FILE']).toBe(index);
    expect(existsSync(index)).toBe(false);
  } finally {
    if (previous === undefined) delete process.env['GIT_INDEX_FILE'];
    else process.env['GIT_INDEX_FILE'] = previous;
    removeTree(parent);
  }
});

test('a file that only moved has no changed statements', () => {
  inRepository({ [OLD]: SOURCE }, (repo) => {
    repo.move(OLD, NEW);
    expect(repo.changedStatements(NEW)).toEqual([]);
  });
});

test('a moved file with one edited line has exactly that statement changed', () => {
  inRepository({ [OLD]: SOURCE }, (repo) => {
    repo.move(OLD, NEW);
    repo.write(NEW, SOURCE.replace('step6 = 6', 'step6 = 60'));
    expect(repo.changedStatements(NEW)).toEqual([7]);
  });
});

test('reordered lines count even when git calls the moved file identical', () => {
  inRepository({ [OLD]: SOURCE }, (repo) => {
    repo.move(OLD, NEW);
    const [first = '', ...rest] = SOURCE.split(/(?<=\n)/);
    repo.write(NEW, rest.join('') + first);
    expect(repo.changedStatements(NEW)).toEqual([12]);
  });
});

test('a new file and an edit in place count as they did before renames were followed', () => {
  inRepository({ [OLD]: SOURCE }, (repo) => {
    repo.write(NEW, SOURCE);
    expect(repo.changedStatements(NEW)).toEqual(ALL);
    repo.write(OLD, SOURCE.replace('step2 = 2', 'step2 = 20'));
    expect(repo.changedStatements(OLD)).toEqual([3]);
  });
});

test('a copy is new code even where git is configured to detect copies', () => {
  inRepository({ [OLD]: SOURCE }, (repo) => {
    repo.configure('diff.renames', 'copies');
    repo.copy(OLD, 'old/src/copy.ts');
    repo.write(OLD, SOURCE + 'export const last = 12;\n');
    expect(repo.changedStatements('old/src/copy.ts')).toEqual(ALL);
  });
});

test('a moved file rewritten beyond recognition is new code', () => {
  inRepository({ [OLD]: SOURCE }, (repo) => {
    repo.move(OLD, NEW);
    repo.write(NEW, SOURCE.replaceAll(/step(\d+) = /g, 'renamed$1OfPrice = -'));
    expect(repo.changedStatements(NEW)).toEqual(ALL);
  });
});

test('a path with glob characters is compared with its own base file', () => {
  inRepository({ 'old/src/[id].ts': SOURCE, 'old/src/i.ts': '' }, (repo) => {
    repo.move('old/src/[id].ts', 'new/src/[id].ts');
    repo.write('old/src/i.ts', 'export const other = 1;\n');
    expect(repo.changedStatements('new/src/[id].ts')).toEqual([]);
  });
});

test('skipped rename detection stops the measurement', () => {
  const files = { [OLD]: SOURCE, 'old/src/tax.ts': SOURCE.toUpperCase() };
  inRepository(files, (repo) => {
    repo.move(OLD, 'new/src/a.ts');
    repo.move('old/src/tax.ts', 'new/src/b.ts');
    repo.write('new/src/a.ts', SOURCE + 'export const last = 12;\n');
    repo.write('new/src/b.ts', SOURCE.toUpperCase() + '\n');
    expect(() => repo.changedStatements('new/src/a.ts', 1)).toThrow(
      'Git skipped rename detection for HEAD^..HEAD'
    );
  });
});
