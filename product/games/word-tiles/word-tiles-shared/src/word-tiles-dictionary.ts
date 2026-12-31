import { assert } from '@platform/assert-shared/singleton';
import {
  deferredModule,
  registerDeferred,
} from '@platform/async-shared/deferred';
import { perInstall } from '@platform/cache-shared/fresh-start';

import {
  indexWords,
  MAX_WORD_LENGTH,
  MIN_WORD_LENGTH,
  sha256Hex,
  type WordLookup,
} from './word-tiles-lexicon-codec';
import { ENABLE_SOURCE } from './word-tiles-lexicon-source';
import { buildWordTrie, trieHas, type WordTrie } from './word-tiles-trie';

export type LexiconIdentity = {
  readonly key: string;
  readonly id: string;
  readonly version: string;
  readonly words: number;
  readonly listSha256: string;
  readonly artifactSha256: string;
  readonly notice: string;
};

export type Lexicon = {
  readonly identity: LexiconIdentity;
  readonly trie: WordTrie;
  readonly has: (word: string) => boolean;
};

const ENABLE_WORDS = deferredModule(
  () => import('./word-tiles-lexicon-enable-data')
);

type LexiconEntry = {
  readonly identity: LexiconIdentity;
  readonly load: () => Promise<Lexicon>;
};

export const ENABLE_LEXICON: LexiconIdentity = {
  key: 'enable1.90ef7a729517',
  id: 'enable1',
  version: 'ENABLE2K',
  words: 168_551,
  listSha256:
    '90ef7a729517b2935581ee272b5c9f0530967699798fb52c84393e93479f599c',
  artifactSha256:
    'e64649d011abd1978702257604695466e6676ee46223120e9b2c7713b5f510f6',
  notice: ENABLE_SOURCE.notice,
};

export const SHORT_LEXICON: LexiconIdentity = {
  key: 'enable7.4de5a918e5a2',
  id: 'enable7',
  version: 'ENABLE2K · 2–7',
  words: 51948,
  listSha256:
    '4de5a918e5a2c6e0ef1ec8495298b60893c391a87ac7300ed0c4d7392863ba33',
  artifactSha256:
    '3e05fddf14c59756b7483a5893d834ac78bedcddbb4602e3b31e73c2b1b4fe20',
  notice: ENABLE_SOURCE.notice,
};

const SHORT_WORD_LENGTH = 7;

const CATALOG: readonly LexiconEntry[] = [
  {
    identity: SHORT_LEXICON,
    load: async () => {
      await loadLocalLexicon(ENABLE_LEXICON.key);
      const verified = await ENABLE_WORDS.load();
      return lexiconOver(
        SHORT_LEXICON,
        verified.ENABLE_WORDS,
        SHORT_WORD_LENGTH
      );
    },
  },
  {
    identity: ENABLE_LEXICON,
    load: () =>
      ENABLE_WORDS.load().then((data) =>
        lexiconFromArtifact(ENABLE_LEXICON, data.ENABLE_WORDS)
      ),
  },
];

export const DEFAULT_LEXICON_KEY = ENABLE_LEXICON.key;

export function lexiconIdentity(key: string): LexiconIdentity | null {
  return CATALOG.find((entry) => entry.identity.key === key)?.identity ?? null;
}

export function normalizeWord(input: string): string | null {
  if (input.length < MIN_WORD_LENGTH || input.length > MAX_WORD_LENGTH)
    return null;
  let word = '';
  for (let at = 0; at < input.length; at++) {
    const code = input.charCodeAt(at);
    if (code >= 65 && code <= 90) word += input[at];
    else if (code >= 97 && code <= 122) word += String.fromCharCode(code - 32);
    else return null;
  }
  return word;
}

function completeTrie(
  identity: LexiconIdentity,
  artifact: string,
  longest: number
): WordTrie {
  const trie = buildWordTrie(artifact, longest);
  if (trie.words !== identity.words)
    throw new LexiconUnavailableError(
      identity.key,
      'the word list is incomplete'
    );
  return trie;
}

function lexiconOver(
  identity: LexiconIdentity,
  artifact: string,
  longest: number
): Lexicon {
  let built: WordTrie | undefined;
  const trie = (): WordTrie => {
    built ??= completeTrie(identity, artifact, longest);
    return built;
  };
  return {
    identity,
    get trie() {
      return trie();
    },
    has: (word) => trieHas(trie(), word),
  };
}

export async function lexiconFromArtifact(
  identity: LexiconIdentity,
  artifact: string
): Promise<Lexicon> {
  const checksum = await sha256Hex(artifact);
  if (checksum !== identity.artifactSha256)
    throw new LexiconUnavailableError(
      identity.key,
      'the word list does not match its pinned checksum'
    );
  return lexiconOver(identity, artifact, MAX_WORD_LENGTH);
}

export class LexiconUnavailableError extends Error {
  readonly key: string;
  constructor(key: string, reason: string) {
    assert.string(key, 'LexiconUnavailableError requires a string lexicon key');
    assert.nonEmptyString(
      reason,
      'LexiconUnavailableError requires a non-empty reason'
    );
    super(`Word list ${key} is unavailable: ${reason}`);
    this.key = key;
  }
}

function cache() {
  return {
    loaded: new Map<string, Lexicon>(),
    loading: new Map<string, Promise<Lexicon>>(),
  };
}
const localCache = perInstall(cache);

export function loadLocalLexicon(key: string): Promise<Lexicon> {
  return load(key, localCache());
}

registerDeferred(() => loadLocalLexicon(SHORT_LEXICON.key));

export async function verifiedLookup(): Promise<WordLookup> {
  await loadLocalLexicon(DEFAULT_LEXICON_KEY);
  return indexWords((await ENABLE_WORDS.load()).ENABLE_WORDS);
}

function load(
  key: string,
  { loaded, loading }: ReturnType<typeof cache>,
  remoteLexicon?: (identity: LexiconIdentity) => Promise<Lexicon>
): Promise<Lexicon> {
  const ready = loaded.get(key);
  if (ready !== undefined) return Promise.resolve(ready);
  const pending = loading.get(key);
  if (pending !== undefined) return pending;
  const entry = CATALOG.find((e) => e.identity.key === key);
  if (entry === undefined)
    return Promise.reject(
      new LexiconUnavailableError(key, 'it is not a known word list')
    );
  const load = (remoteLexicon ? remoteLexicon(entry.identity) : entry.load())
    .then((lexicon) => {
      loaded.set(key, lexicon);
      return lexicon;
    })
    .finally(() => loading.delete(key));
  loading.set(key, load);
  return load;
}

export const dictionary = {
  cache,
  load,
  localCache,
  SHORT_WORD_LENGTH,
  lexiconOver,
};
