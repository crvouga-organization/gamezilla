import { expect, spyOn, test } from 'bun:test';
import { openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import entry from '../src/word-tiles.actor';
import * as analysis from '../src/word-tiles-analysis';
import { wordTilesDefinition } from '../src/word-tiles-analysis';
import { analyzeTurn } from '../src/word-tiles-analysis-worker';
import { chooseWordTilesProposal } from '../src/word-tiles-bot';
import {
  benchmarkRack,
  bestExchangePlan,
  movesNearBestEquity,
} from '../src/word-tiles-equity';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
  normalizeWord,
  SHORT_LEXICON,
} from '../src/word-tiles-lexicon';
import {
  decodeFrontCoded,
  includesWord,
} from '../src/word-tiles-lexicon-codec';
import { generateMoves } from '../src/word-tiles-moves';
import { encodePosition, newPosition } from '../src/word-tiles-position';
import { scheduledWordTilesBots } from '../src/word-tiles-scheduled';
import * as tries from '../src/word-tiles-trie';

const opening = newPosition(2, DEFAULT_LEXICON_KEY);
const position = encodePosition(opening);
const rack = [11, 0, 80, 76, 17, 70, 53];

test('word normalization enforces the dictionary alphabet and board length', () => {
  expect(normalizeWord('aB')).toBe('AB');
  expect(normalizeWord('s'.repeat(15))).toBe('S'.repeat(15));
  for (const invalid of ['A', 'A'.repeat(16), 'a-b', 'café', 'A B'])
    expect(normalizeWord(invalid)).toBeNull();
});

test('malformed requests and reply shapes never pass the analysis contract', async () => {
  expect(wordTilesDefinition.input(null)).toBe(false);
  expect(wordTilesDefinition.input({ kind: 'hint', hand: '1' })).toBe(false);
  expect(wordTilesDefinition.output(null)).toBe(false);
  expect(wordTilesDefinition.output({ kind: 'unknown' })).toBe(false);
  const actor = start();
  try {
    await expect(
      actor.ask({ kind: 'hint', position: 'bad', hand: '1' })
    ).rejects.toThrow('Invalid Word Tiles position');
    await expect(
      actor.ask({ kind: 'benchmark', position, hand: 'bad' })
    ).rejects.toThrow('Invalid Word Tiles rack');
  } finally {
    actor.stop();
  }
});

test('review excludes unavailable dictionaries and mismatched private racks', async () => {
  const move = { action: 'play:g8R.h8A.i8T', quick: true, rack: 'ABCDEFG' };
  expect(analyzeTurn(opening, move, null)).toEqual({
    best: null,
    comparison: null,
  });
  const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
  expect(analyzeTurn(opening, move, lexicon).comparison).toBeNull();
  expect(
    analyzeTurn(opening, { ...move, action: 'pass', rack: 'Z' }, lexicon)
      .comparison
  ).toBeNull();
});

test('bot search yields to the caller when no remote actor or hand is available', () => {
  const options = {
    position,
    strength: 'medium' as const,
    random: () => 0,
    hand: rack.join(','),
  };
  const unexpected = () => {
    throw new Error('Unexpected asynchronous proposal');
  };
  expect(
    scheduledWordTilesBots.search({ ...options, hand: null }, unexpected)
  ).toBeNull();
  expect(scheduledWordTilesBots.search(options, unexpected)).toBeNull();
});

function start() {
  return openActor(wordTilesDefinition, {
    host: (name) => {
      expect(name).toBe('word-tiles');
      const [client, worker] = localPorts();
      entry(worker);
      return client;
    },
  });
}

test('the worker prepares pinned lists and compact lookups cross block boundaries', async () => {
  const actor = start();
  try {
    const result = await actor.ask({
      kind: 'prepare',
      key: DEFAULT_LEXICON_KEY,
    });
    if (result.kind !== 'prepare' || !result.lookup)
      throw new Error('Missing lookup');
    const { lookup } = result;
    const words = decodeFrontCoded(lookup.artifact);
    for (const index of [0, 1, 63, 64, 65, 127, 128, words.length - 1]) {
      expect(includesWord(lookup, words[index]?.toUpperCase() ?? '')).toBe(
        true
      );
    }
    for (const miss of ['A', 'hook', 'HOOKZ', 'ZZZZZZZZZZZZZZZ'])
      expect(includesWord(lookup, miss)).toBe(false);
    expect(
      await actor.ask({ kind: 'prepare', key: SHORT_LEXICON.key })
    ).toEqual({ kind: 'prepare', lookup: null });
    await expect(
      actor.ask({ kind: 'prepare', key: 'unknown' })
    ).rejects.toThrow('not a known word list');
  } finally {
    actor.stop();
  }
});

test('actor selects the same plays, exchanges and strength as direct search', async () => {
  const actor = start();
  try {
    const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
    const input = {
      board: opening.board,
      ruleset: opening.ruleset,
      rack,
      trie: lexicon.trie,
    };
    const hand = rack.join(',');
    const { moves } = generateMoves({ ...input, budget: 120000 });
    const best = movesNearBestEquity(moves, rack, opening.bag, 0)[0];
    expect(best).toBeDefined();
    expect(await actor.ask({ kind: 'hint', position, hand })).toEqual({
      kind: 'hint',
      move: best?.move ?? null,
      exchange: null,
    });
    const stuck = [92, 90, 91, 47, 48, 49, 29];
    expect(
      await actor.ask({ kind: 'hint', position, hand: stuck.join(',') })
    ).toEqual({
      kind: 'hint',
      move: null,
      exchange: bestExchangePlan(stuck, opening.bag),
    });
    expect(await actor.ask({ kind: 'benchmark', position, hand })).toEqual({
      kind: 'benchmark',
      benchmark: benchmarkRack({ ...input, budget: 8000 }),
    });
  } finally {
    actor.stop();
  }
});

test('cancelled analysis cannot replace the next private or public review', async () => {
  const actor = start();
  try {
    const controller = new AbortController();
    const request = {
      kind: 'review',
      position,
      action: 'play:g8R.h8A.i8T',
      quick: false,
      rack: 'RETAINS',
    } as const;
    const stale = actor.ask(request, { signal: controller.signal });
    controller.abort(new Error('superseded'));
    await expect(stale).rejects.toThrow('superseded');
    const next = await actor.ask(request);
    const publicTurn = await actor.ask({ ...request, rack: null });
    if (next.kind !== 'review' || publicTurn.kind !== 'review')
      throw new Error('Expected review');
    expect(next.analysis.comparison?.bingo?.tiles).toHaveLength(7);
    expect(publicTurn.analysis.comparison).toBeNull();
    expect(publicTurn.analysis.best).toEqual(next.analysis.best);
    expect(actor.pending()).toBe(0);
  } finally {
    actor.stop();
  }
});

test('remote board lookups share one compressed list and never build a UI trie', async () => {
  const actor = start();
  const service = spyOn(analysis, 'wordTilesActor').mockReturnValue(actor);
  const building = spyOn(tries, 'buildWordTrie');
  try {
    const [full, short] = await Promise.all([
      loadLexicon(DEFAULT_LEXICON_KEY),
      loadLexicon(SHORT_LEXICON.key),
    ]);
    const builds = building.mock.calls.length;
    expect(full.has('AARDVARK')).toBe(true);
    expect(short.has('AARDVARK')).toBe(false);
    expect(short.has('HOOK')).toBe(true);
    expect(full.has('hook')).toBe(false);
    expect(await loadLexicon(DEFAULT_LEXICON_KEY)).toBe(full);
    expect(building).toHaveBeenCalledTimes(builds);
  } finally {
    building.mockRestore();
    service.mockRestore();
    actor.stop();
  }
});

test('scheduled rack searches preserve the seeded proposal and consume no draws after cancellation', async () => {
  const actor = start();
  const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
  const service = spyOn(analysis, 'wordTilesActor').mockReturnValue(actor);
  try {
    const hand = rack.join(',');
    for (const strength of ['easy', 'medium', 'hard'] as const) {
      let draws = 0;
      const random = () => {
        draws++;
        return 0.72;
      };
      const expected = chooseWordTilesProposal({
        position: opening,
        hand,
        lexicon,
        difficulty: strength,
        random,
      });
      const count = draws;
      draws = 0;
      const actual = await new Promise<string | null>((resolve) => {
        const options = { position, hand, strength, random };
        const stop = scheduledWordTilesBots.search(options, () =>
          resolve('cancelled')
        );
        stop?.();
        expect(scheduledWordTilesBots.search(options, resolve)).toBeFunction();
      });
      expect(actual).toBe(expected);
      expect(draws).toBe(count);
    }
  } finally {
    service.mockRestore();
    actor.stop();
  }
});
