import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { MAX_WORD_LENGTH, MIN_WORD_LENGTH } from './word-tiles-lexicon-codec';

export type WordTrie = {
  readonly words: number;
  readonly nodes: number;
  readonly letters: (node: number) => number;
  readonly child: (node: number, letter: number) => number;
  readonly terminal: (node: number) => boolean;
  readonly forEachChild: (
    node: number,
    visit: (letter: number, child: number) => void
  ) => void;
};

export const ROOT_NODE = 0;
export const LETTER_COUNT = 26;
export const ANY_LETTER = (1 << LETTER_COUNT) - 1;

const WORD_ENDS_HERE = 1 << LETTER_COUNT;

type TrieBuild = {
  readonly letters: Int32Array;
  readonly firstChild: Int32Array;
  readonly pathLetters: Int32Array;
  readonly waitingLetters: Int32Array;
  readonly waitingFirstChild: Int32Array;
  readonly waiting: Int32Array;
  readonly spelled: Uint8Array;
  readonly longest: number;
  size: number;
  depth: number;
  grown: number;
  words: number;
};

function sharedPrefixAt(artifact: string, at: number, depth: number): number {
  const shared = artifact.charCodeAt(at) - 65;
  if (shared < 0 || shared > MAX_WORD_LENGTH || shared > depth)
    throw new Error(`malformed lexicon artifact at ${at}`);
  return shared;
}

function writeChildren(build: TrieBuild, depth: number): number {
  const first = build.size;
  const from = depth * LETTER_COUNT;
  const count = build.waiting[depth] ?? 0;
  for (let n = 0; n < count; n++) {
    build.letters[first + n] = build.waitingLetters[from + n] ?? 0;
    build.firstChild[first + n] = build.waitingFirstChild[from + n] ?? 0;
  }
  build.size = first + count;
  build.waiting[depth] = 0;
  return first;
}

function finishNodesBelow(build: TrieBuild, depth: number): void {
  for (let at = build.grown; at > depth; at--) {
    const firstChild = writeChildren(build, at);
    const siblings = build.waiting[at - 1] ?? 0;
    const slot = (at - 1) * LETTER_COUNT + siblings;
    build.waitingLetters[slot] = build.pathLetters[at] ?? 0;
    build.waitingFirstChild[slot] = firstChild;
    build.waiting[at - 1] = siblings + 1;
  }
  build.grown = Math.min(build.grown, depth);
}

function appendLetter(build: TrieBuild, start: number): void {
  const letters = present(
    build.pathLetters[build.grown],
    'build.pathLetters[build.grown]'
  );
  const letter =
    1 << present(build.spelled[build.grown], 'build.spelled[build.grown]');
  if ((letters & ANY_LETTER) >= letter)
    throw new Error(`malformed lexicon order at ${start}`);
  build.pathLetters[build.grown] = letters | letter;
  build.grown++;
  build.pathLetters[build.grown] = 0;
}

function finishWord(build: TrieBuild, start: number, end: number): number {
  if (build.depth < MIN_WORD_LENGTH)
    throw new Error(`malformed lexicon word at ${start}`);
  if (build.depth > build.longest) return end;
  for (let depth = build.grown; depth < build.depth; depth++)
    appendLetter(build, start);
  build.pathLetters[build.depth] =
    present(build.pathLetters[build.depth], 'build.pathLetters[build.depth]') |
    WORD_ENDS_HERE;
  build.words++;
  return end;
}

function insertEntry(
  build: TrieBuild,
  artifact: string,
  start: number
): number {
  build.depth = sharedPrefixAt(artifact, start, build.depth);
  finishNodesBelow(build, build.depth);
  for (let at = start + 1; at < artifact.length; at++) {
    const code = artifact.charCodeAt(at);
    if (code < 97 || code > 122) return finishWord(build, start, at);
    if (build.depth === MAX_WORD_LENGTH)
      throw new Error(`malformed lexicon word at ${start}`);
    build.spelled[build.depth] = code - 97;
    build.depth++;
  }
  return finishWord(build, start, artifact.length);
}

function finishRoot(build: TrieBuild): void {
  finishNodesBelow(build, 0);
  build.firstChild[ROOT_NODE] = writeChildren(build, 0);
  build.letters[ROOT_NODE] = build.pathLetters[0] ?? 0;
}

const MAX_TRIE_CAPACITY = 10_000_000;

function startBuild(capacity: number, longest: number): TrieBuild {
  const depths = MAX_WORD_LENGTH + 1;
  return {
    letters: new Int32Array(capacity),
    firstChild: new Int32Array(capacity),
    pathLetters: new Int32Array(depths),
    waitingLetters: new Int32Array(depths * LETTER_COUNT),
    waitingFirstChild: new Int32Array(depths * LETTER_COUNT),
    waiting: new Int32Array(depths),
    spelled: new Uint8Array(MAX_WORD_LENGTH),
    longest,
    size: 1,
    depth: 0,
    grown: 0,
    words: 0,
  };
}

function countLetters(letters: number): number {
  const pairs = letters - ((letters >>> 1) & 0x55555555);
  const fours = (pairs & 0x33333333) + ((pairs >>> 2) & 0x33333333);
  return Math.imul((fours + (fours >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export function buildWordTrie(
  artifact: string,
  longest: number = MAX_WORD_LENGTH
): WordTrie {
  const capacity = artifact.length + 1;
  assert.inRange(
    capacity,
    1,
    MAX_TRIE_CAPACITY,
    'word trie node capacity must be within supported bounds'
  );
  const build = startBuild(capacity, longest);
  let at = 0;
  for (let entry = 0; entry < artifact.length; entry++) {
    if (at >= artifact.length) break;
    at = insertEntry(build, artifact, at);
  }
  finishRoot(build);
  const { size, words } = build;
  const letters = build.letters.slice(0, size);
  const firstChild = build.firstChild.slice(0, size);
  const trie: WordTrie = {
    words,
    nodes: size,
    letters: (node) => (letters[node] ?? 0) & ANY_LETTER,
    child: (node, letter) => {
      const from = present(letters[node], 'letters[node]');
      const wanted = 1 << letter;
      return (from & wanted) === 0
        ? -1
        : present(firstChild[node], 'firstChild[node]') +
            countLetters(from & (wanted - 1));
    },
    terminal: (node) => ((letters[node] ?? 0) & WORD_ENDS_HERE) !== 0,
    forEachChild: (node, visit) => {
      for (let letter = 0; letter < LETTER_COUNT; letter++) {
        const next = trie.child(node, letter);
        if (next !== -1) visit(letter, next);
      }
    },
  };
  return trie;
}

export function trieHas(trie: WordTrie, word: string): boolean {
  let node = ROOT_NODE;
  for (let at = 0; at < word.length; at++) {
    const code = word.charCodeAt(at) - 65;
    if (code < 0 || code > 25) return false;
    node = trie.child(node, code);
    if (node === -1) return false;
  }
  return trie.terminal(node);
}
