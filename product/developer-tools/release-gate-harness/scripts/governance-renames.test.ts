import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { governanceInvariantViolations } from '@platform/workspace-cli-harness/governance-violations';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { governanceErrors } from './pr-governance';
import { readChangedFiles } from './verify-pr-preflight';

isolateGitFixtures();

const original = 'old/required-checks/verify-end.json';
const moved = 'new/required-checks/verify-end.json';
const valid = JSON.stringify(
  { context: 'verify:end', integration_id: 15368 },
  null,
  2
);

function checkMove(destination?: string, text = valid) {
  const root = mkdtempSync(join(tmpdir(), 'governance-move-'));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
      { cwd: root }
    );
  try {
    git('init', '-q');
    mkdirSync(join(root, dirname(original)), { recursive: true });
    writeFileSync(join(root, original), valid);
    git('add', '.');
    git('commit', '-qm', 'base');
    git('rm', '-q', original);
    if (destination) {
      mkdirSync(join(root, dirname(destination)), { recursive: true });
      writeFileSync(join(root, destination), text);
      git('add', '.');
    }
    git('commit', '-qm', 'change');
    const changed = readChangedFiles('HEAD^', 'HEAD', root);
    expect(changed.allChanged).toContain(original);
    expect(changed.renames.get(original)).toBe(destination);
    expect(changed.amtChanged).toEqual(destination ? [destination] : []);
    return governanceErrors(changed.allChanged, changed.renames, root);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}

describe('governance renames', () => {
  test('allows a required check to move between registries', () => {
    expect(checkMove(moved)).toEqual([]);
  });

  test('checks the proposed content at the new path', () => {
    expect(checkMove(moved, valid.replace('15368', '42')).join()).toContain(
      moved + ' must pin GitHub Actions'
    );
  });

  test('rejects a deleted required check', () => {
    expect(checkMove().join()).toContain(original + ' was deleted');
  });

  test('rejects a move outside the registry', () => {
    expect(checkMove('new/verify-end.json').join()).toContain(
      original + ' moved away from its governance path'
    );
  });

  test('an unrelated watched path cannot replace a required file', () => {
    for (const path of [
      '.github/workflows/verify-pr.yml',
      'mise-tasks/ci-contracts',
      'biome.json',
      original,
    ]) {
      const destination = '.github/workflows/other.yml';
      const errors = governanceInvariantViolations(
        { [path]: null, [destination]: '{}' },
        new Map([[path, destination]])
      );
      expect(errors.join()).toContain(
        path + ' moved away from its governance path'
      );
    }
  });

  test('a move cannot bypass digest review at the destination', () => {
    const destination = 'biome.json';
    expect(
      governanceInvariantViolations(
        { [destination]: '{}' },
        new Map([['old/biome.json', destination]])
      ).join()
    ).toContain(destination + ' requires a separately reviewed policy digest');
  });
});
