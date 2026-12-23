import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO_ROOT = join(import.meta.dirname, '../../..');

describe('§22.11 no tier coupling outside policy/ and billing/', () => {
  test('the Grit rules are registered with the same allowlist', () => {
    const biome = readFileSync(join(REPO_ROOT, 'biome.json'), 'utf8');
    for (const plugin of [
      'no-tier-vocabulary.grit',
      'no-tier-vocabulary-string.grit',
      'no-tier-words-puzzle.grit',
    ]) {
      expect(biome).toContain(
        `./product/tools-harness/biome-plugins/${plugin}`
      );
    }
    for (const path of [
      'product/permissions-shared/src',
      'product/permissions-client/src',
      'product/permissions-server/src',
      'platform/permissions-shared/src',
      'product/billing-shared/src',
      'product/billing-client/src',
      'product/billing-server/src',
    ]) {
      expect(biome).toContain(`"!**/${path}/**"`);
    }
  });

  test('sign-in state and access internals have their own rules', () => {
    const biome = readFileSync(join(REPO_ROOT, 'biome.json'), 'utf8');
    for (const plugin of [
      'import-access-facts.grit',
      'import-access-model.grit',
      'no-access-state-vocabulary.grit',
    ]) {
      expect(biome).toContain(
        `./product/tools-harness/biome-plugins/${plugin}`
      );
    }
  });
});
