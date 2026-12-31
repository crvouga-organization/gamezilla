import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CHESSBOARD_CONTRACT_PROOFS } from '../src/contract-proofs';

const sources = [
  '.',
  'browser',
  '../../specs',
  '../../chess-board-client/tests',
  '../../chess-board-shared/tests',
  '../../../../developer-tools/storybook-harness/tests/storybook',
];

test('every board property points to unambiguous, existing evidence', () => {
  for (const [property, files] of Object.entries(CHESSBOARD_CONTRACT_PROOFS)) {
    for (const file of files) {
      const matches = sources.filter((source) =>
        existsSync(join(import.meta.dirname, source, file))
      );
      expect(matches, `${property} refers to ${file}`).toHaveLength(1);
    }
  }
});
