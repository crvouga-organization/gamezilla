import { wordTilesActor } from './word-tiles-analysis';
import {
  DEFAULT_LEXICON_KEY,
  dictionary,
  type Lexicon,
  type LexiconIdentity,
  LexiconUnavailableError,
  lexiconIdentity,
  SHORT_LEXICON,
} from './word-tiles-dictionary';
import {
  includesWord,
  MAX_WORD_LENGTH,
  type WordLookup,
} from './word-tiles-lexicon-codec';

export {
  DEFAULT_LEXICON_KEY,
  ENABLE_LEXICON,
  type Lexicon,
  type LexiconIdentity,
  LexiconUnavailableError,
  lexiconFromArtifact,
  lexiconIdentity,
  normalizeWord,
  SHORT_LEXICON,
} from './word-tiles-dictionary';

const { cache, load, localCache, SHORT_WORD_LENGTH, lexiconOver } = dictionary;
const browserCache = cache();
function currentCache() {
  return wordTilesActor().remote ? browserCache : localCache;
}

export function loadedLexicon(key: string): Lexicon | null {
  return currentCache().loaded.get(key) ?? null;
}

export function requireLexicon(key: string): Lexicon {
  const lexicon = loadedLexicon(key);
  if (lexicon !== null) return lexicon;
  throw new LexiconUnavailableError(
    key,
    lexiconIdentity(key) === null
      ? 'it is not a known word list'
      : 'it has not loaded'
  );
}

export function loadLexicon(key: string): Promise<Lexicon> {
  if (!wordTilesActor().remote) return load(key, localCache);
  if (key === SHORT_LEXICON.key)
    return load(DEFAULT_LEXICON_KEY, browserCache, remoteLexicon).then(() =>
      load(key, browserCache, remoteLexicon)
    );
  return load(key, browserCache, remoteLexicon);
}

const browser: { lookup?: WordLookup } = {};
async function remoteLexicon(identity: LexiconIdentity): Promise<Lexicon> {
  const short = identity.key === SHORT_LEXICON.key;

  const result = await wordTilesActor().ask({
    kind: 'prepare',
    key: identity.key,
  });
  if (result.kind !== 'prepare')
    throw new LexiconUnavailableError(identity.key, 'unexpected response');
  if (result.lookup) browser.lookup = result.lookup;
  const words = browser.lookup;
  if (!words)
    throw new LexiconUnavailableError(identity.key, 'missing word list');
  const longest = short ? SHORT_WORD_LENGTH : MAX_WORD_LENGTH;
  const local = lexiconOver(identity, words.artifact, longest);
  return {
    identity,
    has: (word) => word.length <= longest && includesWord(words, word),
    get trie() {
      return local.trie;
    },
  };
}
