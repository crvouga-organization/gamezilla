import { expect, test } from 'bun:test';
import {
  ENABLE_LEXICON,
  LexiconUnavailableError,
  lexiconFromArtifact,
  requireLexicon,
} from '@libs/word-tiles-shared-ts/word-tiles-lexicon';

test('LexiconUnavailableError formats key and reason and validates inputs', async () => {
  const err = new LexiconUnavailableError('enable', 'missing artifact');
  expect(err.key).toBe('enable');
  expect(err.message).toBe('Word list enable is unavailable: missing artifact');
  expect(() => new LexiconUnavailableError('enable', '')).toThrow();

  expect(() => requireLexicon('nonexistent-lexicon')).toThrow(
    LexiconUnavailableError
  );

  await expect(
    lexiconFromArtifact(ENABLE_LEXICON, 'bad')
  ).rejects.toBeInstanceOf(LexiconUnavailableError);
});
