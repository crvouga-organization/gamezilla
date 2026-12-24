import { expect, test } from 'bun:test';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { specificationNeedsIn } from '@product/game-plugins-harness/load-specification-needs';
import { removeTree } from '@platform/fs-server/remove-tree';

const isNeed = (value: string): value is 'turns' | 'two seats' =>
  value === 'turns' || value === 'two seats';

function fixture(check: (dir: string) => void) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'game-needs-')));
  try {
    const dir = join(root, 'specifications');
    mkdirSync(dir);
    check(dir);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}

test('specification discovery parses sorted JSON on every read and rejects empty or invalid needs', () => {
  fixture((dir) => {
    const read = () => specificationNeedsIn(dir, isNeed);
    expect(read).toThrow('No game specifications');
    const path = join(dir, 'game-turns.json');
    writeFileSync(path, '["turns"]');
    writeFileSync(join(dir, 'a-puzzle.json'), '["two seats"]');
    expect(Object.keys(read())).toEqual(['a-puzzle', 'game-turns']);
    expect(read()['game-turns']).toEqual(['turns']);
    writeFileSync(path, '["two seats","turns"]');
    expect(read()['game-turns']).toEqual(['two seats', 'turns']);
    for (const value of [
      '[]',
      '{}',
      '[',
      'null',
      '["turns","turns"]',
      '["unknown"]',
      '[1]',
      '["turns",null]',
      '{"default":["turns"]}',
    ]) {
      writeFileSync(path, value);
      expect(read).toThrow();
    }
  });
});

test('specifications reject aliases, directories and noncanonical names', () => {
  fixture((dir) => {
    const read = () => specificationNeedsIn(dir, isNeed);
    const outside = join(dir, '../outside.json');
    writeFileSync(outside, '["turns"]');
    const alias = join(dir, '../alias');
    symlinkSync(dir, alias);
    expect(() => specificationNeedsIn(alias, isNeed)).toThrow('owned');
    const path = join(dir, 'local.json');
    for (const create of [
      () => symlinkSync(outside, path),
      () => linkSync(outside, path),
      () => mkdirSync(path),
    ]) {
      create();
      expect(read).toThrow();
      removeTree(path);
    }
    for (const file of [
      '.hidden.json',
      'Bad.json',
      'one--two.json',
      'a.json.ts',
      'a%2fb.json',
      'a#tag.json',
    ]) {
      writeFileSync(join(dir, file), '["turns"]');
      expect(read).toThrow('Unexpected');
      removeTree(join(dir, file));
    }
  });
});
