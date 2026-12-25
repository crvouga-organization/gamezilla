import { describe, expect, test } from 'bun:test';
import {
  claimsSpecFile,
  contextSpecAt,
  isSpecPath,
  specKey,
} from '@platform/conformance-shared/spec-paths';

const ROOT = 'specs';

describe('a repo path', () => {
  test.each([
    [`${ROOT}/pong/pong-rally.feature`, 'pong', 'pong-rally.feature'],
    [
      'product/games/pong/specs/pong-rally.feature',
      'pong',
      'pong-rally.feature',
    ],
    [
      'product/play/specs/daily-puzzle-limit.dmn',
      'play',
      'daily-puzzle-limit.dmn',
    ],
    ['platform/db/specs/budgets.feature', 'db', 'budgets.feature'],
  ])('%s belongs to its context', (path, context, file) => {
    expect(contextSpecAt(path)).toEqual({ context, file });
    expect(specKey(path)).toBe(`${context}/${file}`);
    expect(specKey(`/repo/${path}`)).toBe(`${context}/${file}`);
    expect(isSpecPath(path)).toBe(true);
  });

  test.each([
    'product/games/pong/pong-shared/src/pong.ts',
    'product/games/pong/client-ts/specs/notes.md',
    'product/games/specs.ts',
    'docs/BDD.md',
    'platform/specs/x.feature',
  ])('%s is not a spec', (path) => {
    expect(isSpecPath(path)).toBe(false);
    expect(contextSpecAt(path)).toBeNull();
  });

  test('a product-wide file is a spec but belongs to no context', () => {
    for (const path of [
      `${ROOT}/conformance.yaml`,
      `product/developer-tools/${ROOT}/conformance.yaml`,
      `product/shared-kernel/${ROOT}/ubiquitous-language.yml`,
    ]) {
      expect(isSpecPath(path)).toBe(true);
      expect(contextSpecAt(path)).toBeNull();
    }
    expect(
      contextSpecAt(`product/developer-tools/${ROOT}/ubiquitous-language.yml`)
    ).toEqual({ context: 'developer-tools', file: 'ubiquitous-language.yml' });
  });
});

test('packages sharing a context claim disjoint files that cover it', () => {
  const files = ['board-motion.feature', 'opening.feature', 'rating.dmn'];
  const board = files.filter((file) => claimsSpecFile(['board-*'], file));
  const rest = files.filter((file) => claimsSpecFile(['!board-*'], file));
  expect(board).toEqual(['board-motion.feature']);
  expect(rest).toEqual(['opening.feature', 'rating.dmn']);
  expect(files.every((file) => claimsSpecFile(undefined, file))).toBe(true);
});
