import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { parseCell } from '@product/word-tiles-shared/word-tiles-board';
import { parseHand } from '@product/word-tiles-shared/word-tiles-hidden';
import { DEFAULT_LEXICON_KEY } from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  decodePosition,
  EMPTY_BOARD,
} from '@product/word-tiles-shared/word-tiles-position';
import {
  encodePuzzle,
  wordTilesPuzzlePacks,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { RULESET } from '@product/word-tiles-shared/word-tiles-ruleset';
import { TILES } from '@product/word-tiles-shared/word-tiles-tiles';
import { hiddenOf, seatOf, type WordTilesTable } from './seating';

export function viewOf(s: WordTilesTable, observer: string) {
  const position = present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  );
  const rack = hiddenOf(s).racks[seatOf(observer)] ?? [];
  return { position, rack: parseHand(rack.join(',')) ?? [] };
}

export function rackLetters(s: WordTilesTable, actor: string): string {
  return (hiddenOf(s).racks[seatOf(actor)] ?? [])
    .map((id) => TILES[id]?.symbol ?? '')
    .sort()
    .join('');
}

export function lettersBetween(
  s: WordTilesTable,
  from: string,
  to: string
): string {
  const board = present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  ).board;
  const size = Math.sqrt(board.length);
  const first = present(parseCell(from, size), 'parseCell(from)');
  const last = present(parseCell(to, size), 'parseCell(to)');
  const step = last - first >= size ? size : 1;
  assert.positiveInteger(
    step,
    'word tiles span step must be a positive integer'
  );
  const count = Math.floor((last - first) / step) + 1;
  let word = '';
  for (let n = 0; n < count; n++) word += board[first + n * step];
  return word;
}

export function boardLetters(s: WordTilesTable): string {
  return present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  ).board.replaceAll('.', '');
}

export const openChallenge = defineAction<WordTilesTable, [string, number]>({
  name: 'openWordTilesChallenge',
  sample: () => (rng) => ['ZOOKEAR', rng.next() < 0.5 ? 60 : 70],
  act: (s: WordTilesTable, rack: string, target: number) => {
    const definition = encodePuzzle({
      ruleset: RULESET.id,
      lexicon: DEFAULT_LEXICON_KEY,
      board: EMPTY_BOARD,
      rack,
      target,
    });
    const start = wordTilesPuzzlePacks.rules.initial(definition);
    if (!start.accepted) throw new Error('the challenge cannot start');
    s.challenge = { definition, state: start.state, published: false };
    s.refusal = null;
    s.last = null;
  },
});

export function lastRefusal(s: WordTilesTable, actor?: string): string | null {
  if (actor !== undefined && s.lastActor !== actor) return null;
  return s.refusal;
}

export function lastScore(s: WordTilesTable) {
  return s.last;
}

export function challengePublished(s: WordTilesTable): boolean {
  return s.challenge?.published === true;
}

export function challengeSolved(s: WordTilesTable): boolean {
  const challenge = s.challenge;
  return (
    challenge !== null &&
    wordTilesPuzzlePacks.rules.complete(challenge.definition, challenge.state)
  );
}
