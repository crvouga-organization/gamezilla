import { parseAction } from './word-tiles-action';
import type { Request, Result, TurnAnalysis } from './word-tiles-analysis';
import { wordTilesChoices } from './word-tiles-bot';
import {
  DEFAULT_LEXICON_KEY,
  type Lexicon,
  loadLocalLexicon,
  verifiedLookup,
} from './word-tiles-dictionary';
import {
  benchmarkRack,
  bestExchangePlan,
  movesNearBestEquity,
} from './word-tiles-equity';
import { parseHand } from './word-tiles-hidden';
import { generateMoves } from './word-tiles-moves';
import { evaluatePlacement } from './word-tiles-placement';
import { decodePosition, type WordTilesPosition } from './word-tiles-position';
import { bestWithSameTiles, rackComparison } from './word-tiles-rack-review';

export function analyzeTurn(
  before: WordTilesPosition,
  {
    action,
    quick,
    rack,
  }: Pick<Extract<Request, { kind: 'review' }>, 'action' | 'quick' | 'rack'>,
  lexicon: Lexicon | null
): TurnAnalysis {
  if (!lexicon) return { best: null, comparison: null };
  const parsed = parseAction(action);
  const placed = parsed?.kind === 'place' ? parsed.placed : [];
  const scored = placed.length
    ? evaluatePlacement(before.board, placed, before.ruleset)
    : null;
  const best = scored?.ok
    ? bestWithSameTiles(before, placed, quick ? 6_000 : 20_000, lexicon)
    : null;
  const comparison =
    rack && parsed && parsed.kind !== 'exchange'
      ? rackComparison(before, rack, placed, {
          points: scored?.ok ? scored.score.total : 0,
          lexicon,
        })
      : null;
  return { best, comparison };
}

export async function analyze(
  request: Request,
  signal: AbortSignal
): Promise<Result> {
  if (request.kind === 'prepare') return prepareLexicon(request.key, signal);
  const position = decodePosition(request.position);
  if (!position) throw new Error('Invalid Word Tiles position');
  const lexicon = await loadLocalLexicon(position.lexicon);
  signal.throwIfAborted();
  if (request.kind === 'bot')
    return {
      kind: 'bot',
      choices: wordTilesChoices({
        position,
        lexicon,
        hand: request.hand,
        difficulty: request.difficulty,
      }),
    };
  if (request.kind === 'review')
    return {
      kind: 'review',
      analysis: analyzeTurn(position, request, lexicon),
    };
  const rack = parseHand(request.hand);
  if (!rack) throw new Error('Invalid Word Tiles rack');
  const { board, ruleset, bag } = position;
  const input = { board, ruleset, rack, trie: lexicon.trie };
  if (request.kind === 'benchmark')
    return {
      kind: 'benchmark',
      benchmark: benchmarkRack({ ...input, budget: 8000 }),
    };
  const { moves } = generateMoves({ ...input, budget: 120000 });
  const move = movesNearBestEquity(moves, rack, bag, 0)[0]?.move ?? null;
  return {
    kind: 'hint',
    move,
    exchange: move ? null : bestExchangePlan(rack, bag),
  };
}

async function prepareLexicon(
  key: string,
  signal: AbortSignal
): Promise<Result> {
  const list = await loadLocalLexicon(key);
  signal.throwIfAborted();
  if (list.trie.words !== list.identity.words)
    throw new Error('Incomplete word list');
  return {
    kind: 'prepare',
    lookup: key === DEFAULT_LEXICON_KEY ? await verifiedLookup() : null,
  };
}
