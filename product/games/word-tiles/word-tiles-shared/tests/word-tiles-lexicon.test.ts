import { expect, spyOn, test } from 'bun:test';
import { installAfresh, startAfresh } from '@platform/cache-shared/fresh-start';
import {
  ENABLE_LEXICON,
  LexiconUnavailableError,
  lexiconFromArtifact,
  loadedLexicon,
  loadLexicon,
  requireLexicon,
  SHORT_LEXICON,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  canonicalText,
  decodeFrontCoded,
  encodeFrontCoded,
  sha256Hex,
} from '@product/word-tiles-shared/word-tiles-lexicon-codec';
import { ENABLE_WORDS } from '@product/word-tiles-shared/word-tiles-lexicon-enable-data';
import * as tries from '@product/word-tiles-shared/word-tiles-trie';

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

test('only an app without its files has to load its word list again', async () => {
  const { key } = ENABLE_LEXICON;
  await loadLexicon(key);
  const leaveStart = startAfresh();
  expect(loadedLexicon(key)?.has('HOOK')).toBe(true);
  leaveStart();
  const leaveInstall = installAfresh();
  try {
    expect(loadedLexicon(key)).toBeNull();
    await loadLexicon(key);
    expect(loadedLexicon(key)?.has('HOOK')).toBe(true);
  } finally {
    leaveInstall();
  }
});

test('a loaded word list is built when a word is first looked up, and once', async () => {
  const building = spyOn(tries, 'buildWordTrie');
  try {
    const lexicon = await lexiconFromArtifact(ENABLE_LEXICON, ENABLE_WORDS);
    expect(building).not.toHaveBeenCalled();
    expect(lexicon.has('HOOK')).toBe(true);
    expect(lexicon.has('HOOKZ')).toBe(false);
    expect(lexicon.trie.words).toBe(ENABLE_LEXICON.words);
    expect(building).toHaveBeenCalledTimes(1);
  } finally {
    building.mockRestore();
  }
});

test('a word list with the right checksum but the wrong number of words is refused on use', async () => {
  const lexicon = await lexiconFromArtifact(
    { ...ENABLE_LEXICON, words: ENABLE_LEXICON.words + 1 },
    ENABLE_WORDS
  );
  expect(() => lexicon.has('HOOK')).toThrow('the word list is incomplete');
});

test('the short word list is the pinned one: every word of up to seven letters', async () => {
  const short = decodeFrontCoded(ENABLE_WORDS).filter(
    (word) => word.length <= 7
  );
  expect(short).toHaveLength(SHORT_LEXICON.words);
  expect(await sha256Hex(canonicalText(short))).toBe(SHORT_LEXICON.listSha256);
  expect(await sha256Hex(encodeFrontCoded(short))).toBe(
    SHORT_LEXICON.artifactSha256
  );
  const lexicon = await loadLexicon(SHORT_LEXICON.key);
  expect(lexicon.identity).toBe(SHORT_LEXICON);
  expect(lexicon.trie.words).toBe(SHORT_LEXICON.words);
  expect(short.every((word) => lexicon.has(word.toUpperCase()))).toBe(true);
  expect(lexicon.has('AARDVARK')).toBe(false);
});
