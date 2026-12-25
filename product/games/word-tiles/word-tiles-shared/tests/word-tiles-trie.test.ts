import { expect, test } from 'bun:test';
import {
  decodeFrontCoded,
  encodeFrontCoded,
} from '@libs/word-tiles-shared-ts/word-tiles-lexicon-codec';
import { ENABLE_WORDS } from '@libs/word-tiles-shared-ts/word-tiles-lexicon-enable-data';
import {
  buildWordTrie,
  ROOT_NODE,
  trieHas,
  type WordTrie,
} from '@libs/word-tiles-shared-ts/word-tiles-trie';

function prefixCount(words: readonly string[]): number {
  const prefixes = new Set<string>();
  for (const word of words)
    for (let end = 1; end <= word.length; end++)
      prefixes.add(word.slice(0, end));
  return prefixes.size + 1;
}

test('the shipped word list builds a trie of exactly its words', () => {
  const words = decodeFrontCoded(ENABLE_WORDS);
  const trie = buildWordTrie(ENABLE_WORDS);
  expect(trie.words).toBe(words.length);
  expect(trie.nodes).toBe(prefixCount(words));
  for (const word of words)
    expect(trieHas(trie, word.toUpperCase())).toBe(true);
  expect(trieHas(trie, 'QZXJ')).toBe(false);
  expect(trieHas(trie, 'A')).toBe(false);
});

test('children are listed in word-list order and only whole words are terminal', () => {
  const trie = buildWordTrie(encodeFrontCoded(['at', 'ate', 'ax', 'be']));
  const roots: number[] = [];
  trie.forEachChild(ROOT_NODE, (letter) => roots.push(letter));
  expect(roots).toEqual([0, 1]);
  expect(trieHas(trie, 'AT')).toBe(true);
  expect(trieHas(trie, 'ATE')).toBe(true);
  expect(trieHas(trie, 'AX')).toBe(true);
  expect(trieHas(trie, 'BE')).toBe(true);
  expect(trieHas(trie, 'A')).toBe(false);
  expect(trieHas(trie, 'B')).toBe(false);
});

function shape(trie: WordTrie): readonly string[] {
  return Array.from({ length: trie.nodes }, (_, node) => {
    const children: string[] = [];
    trie.forEachChild(node, (letter, child) =>
      children.push(`${letter}>${child}`)
    );
    return `${trie.terminal(node) ? 'word' : 'part'} ${children.join(' ')}`;
  });
}

const SOME_WORDS = decodeFrontCoded(ENABLE_WORDS).filter((word) =>
  /^[aqz]/.test(word)
);

test.each([2, 3, 5, 7, 12, 14, 15])(
  'keeping words of up to %i letters builds the trie of that shorter list, node for node',
  (longest) => {
    const shorter = SOME_WORDS.filter((word) => word.length <= longest);
    const expected = buildWordTrie(encodeFrontCoded(shorter));
    const kept = buildWordTrie(encodeFrontCoded(SOME_WORDS), longest);
    expect(kept.words).toBe(shorter.length);
    expect(kept.nodes).toBe(expected.nodes);
    expect(shape(kept)).toEqual(shape(expected));
  }
);

test('a word that follows a longer skipped word keeps the letters they share', () => {
  const trie = buildWordTrie(
    encodeFrontCoded(['abandoned', 'abandons', 'abase', 'abasement', 'abases']),
    8
  );
  expect(trie.words).toBe(3);
  expect(trieHas(trie, 'ABANDONS')).toBe(true);
  expect(trieHas(trie, 'ABASE')).toBe(true);
  expect(trieHas(trie, 'ABASES')).toBe(true);
  expect(trieHas(trie, 'ABANDONED')).toBe(false);
  expect(trieHas(trie, 'ABASEMENT')).toBe(false);
  expect(() => trie.child(trie.nodes, 0)).toThrow();
});

test('the letters after a prefix are one bit each, without the end of a word', () => {
  const trie = buildWordTrie(
    encodeFrontCoded(['at', 'ate', 'ax', 'be', 'zoo'])
  );
  const lettersAfter = (prefix: string): readonly number[] => {
    let node = ROOT_NODE;
    for (const letter of prefix)
      node = trie.child(node, letter.charCodeAt(0) - 65);
    return Array.from({ length: 32 }, (_, bit) => bit).filter(
      (bit) => ((trie.letters(node) >>> bit) & 1) === 1
    );
  };
  expect(lettersAfter('')).toEqual([0, 1, 25]);
  expect(lettersAfter('A')).toEqual([19, 23]);
  expect(lettersAfter('AT')).toEqual([4]);
  expect(lettersAfter('ATE')).toEqual([]);
  expect(lettersAfter('ZO')).toEqual([14]);
});

test('a word list out of order is refused instead of losing words', () => {
  expect(() => buildWordTrie(encodeFrontCoded(['be', 'at']))).toThrow(
    'malformed lexicon order at 3'
  );
  expect(() => buildWordTrie(encodeFrontCoded(['at', 'an']))).toThrow(
    'malformed lexicon order at 3'
  );
  expect(() => buildWordTrie('AatAat')).toThrow('malformed lexicon order at 3');
});

test('a malformed word list is refused where it goes wrong', () => {
  expect(() => buildWordTrie('Bab')).toThrow('malformed lexicon artifact at 0');
  expect(() => buildWordTrie('Aa')).toThrow('malformed lexicon word at 0');
  expect(() => buildWordTrie('Aabcdefghijklmnopq')).toThrow(
    'malformed lexicon word at 0'
  );
  expect(() => buildWordTrie('Aab1')).toThrow(
    'malformed lexicon artifact at 3'
  );
  expect(() => buildWordTrie('AabDcd')).toThrow(
    'malformed lexicon artifact at 3'
  );
});
