import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  DealtHandsRules,
  GameBots,
  GameRecordMetadata,
  GameRules,
  GameSide,
  PlayedPosition,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { actionLayout, formatProposal } from './word-tiles-action';
import { pendingInvalid, resolveProposal } from './word-tiles-authority';
import { chooseWordTilesProposal } from './word-tiles-bot';
import {
  dealHidden,
  decodeHidden,
  encodeHidden,
  handOf,
  parseHand,
  seedFrom,
} from './word-tiles-hidden';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
  requireLexicon,
  SHORT_LEXICON,
} from './word-tiles-lexicon';
import { generateMoves } from './word-tiles-moves';
import { playEncoded, winningSeats } from './word-tiles-play';
import {
  decodePosition,
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from './word-tiles-position';
import {
  RULESET,
  seatOf,
  seatSides,
  sideOf,
  WORD_TILES_FAMILY,
  WORD_TILES_IDS,
  type WordTilesSeatCount,
} from './word-tiles-ruleset';
import { changeSetting, dictionaryKey } from './word-tiles-settings';

import { BLANK, TILE_COUNT, TILE_KINDS } from './word-tiles-tiles';

export const WORD_TILES_REASONS = {
  out: 'rack emptied',
  scoreless: 'six scoreless turns',
} as const;

function decodeOrThrow(position: string): WordTilesPosition {
  const decoded = decodePosition(position);
  if (decoded === null) throw new Error('unreadable Word Tiles position');
  return decoded;
}

function seatsOfHidden(hidden: string): number {
  const raw: unknown = JSON.parse(hidden);
  return typeof raw === 'object' &&
    raw !== null &&
    'racks' in raw &&
    Array.isArray(raw.racks)
    ? raw.racks.length
    : 0;
}

function result(
  position: WordTilesPosition
): Pick<PlayedPosition, 'winner' | 'reason'> {
  if (position.ended === null) return { winner: null, reason: null };
  const leaders = winningSeats(position);
  return {
    winner:
      leaders.length === 1 ? sideOf(present(leaders[0], 'leaders[0]')) : 'draw',
    reason: WORD_TILES_REASONS[position.ended],
  };
}

function hasMatchInventory(position: WordTilesPosition): boolean {
  const remaining = new Map(
    TILE_KINDS.map((kind) => [kind.symbol, kind.count])
  );
  let total = position.racks.reduce((sum, size) => sum + size, position.bag);
  for (const cell of position.board) {
    if (cell === '.') continue;
    const symbol = cell === cell.toUpperCase() ? cell : BLANK;
    const available = remaining.get(symbol);
    if (!available) return false;
    remaining.set(symbol, available - 1);
    total++;
  }
  return total === TILE_COUNT;
}

function played(
  previous: string,
  action: string,
  history: string
): PlayedPosition | null {
  const next = playEncoded(previous, action);
  if (next === null || !hasMatchInventory(next.played.position)) return null;
  const position = next.played.position;
  return {
    position: next.position,
    history: history === '' ? action : `${history} ${action}`,
    turn: sideOf(position.turn),
    label: next.played.label,
    ...result(position),
  };
}

function exampleProposals(position: string, hand: string): readonly string[] {
  const decoded = decodePosition(position);
  const rack = parseHand(hand);
  if (decoded === null || decoded.ended !== null || rack === null) return [];
  if (decoded.pending) return ['accept', 'challenge'];
  const examples = ['pass'];
  if (decoded.bag >= RULESET.exchangeMinimumBag && rack.length > 0)
    examples.push(
      formatProposal({ kind: 'exchange', tiles: rack.slice(0, 1) })
    );
  const search = generateMoves({
    board: decoded.board,
    ruleset: decoded.ruleset,
    rack,
    trie: requireLexicon(decoded.lexicon).trie,
    budget: 2_000,
    maxMoves: 4,
  });
  for (const move of search.moves)
    examples.push(
      formatProposal(
        { kind: 'place', tiles: move.tiles },
        Math.sqrt(decoded.board.length)
      )
    );
  return examples;
}

export const wordTilesHands: DealtHandsRules = {
  deal: (position, random) =>
    encodeHidden(dealHidden(decodeOrThrow(position).seats, seedFrom(random))),
  hand: (hidden, side) => {
    const seats = seatsOfHidden(hidden);
    const decoded = decodeHidden(hidden, seats);
    const seat = seatOf(side, seats);
    if (decoded === null || seat === null)
      throw new Error('unreadable hidden state');
    return handOf(decoded, seat);
  },
  resolve: (position, proposal, hidden) => {
    const lexicon = requireLexicon(decodeOrThrow(position).lexicon);
    const resolution = resolveProposal(position, proposal, hidden, lexicon);
    return resolution.ok
      ? { action: resolution.action, hidden: resolution.hidden }
      : { refusal: resolution.refusal };
  },
  proposals: exampleProposals,
};

export async function prepareWordTiles(): Promise<void> {
  await Promise.all([
    loadLexicon(DEFAULT_LEXICON_KEY),
    loadLexicon(SHORT_LEXICON.key),
  ]);
}

function replayLine(initial: string, actions: readonly string[]) {
  let position = initial;
  let history = '';
  const moves: RecordedMove[] = [];
  for (const action of actions) {
    const next = played(position, action, history);
    if (next === null) return null;
    moves.push({
      action,
      label: next.label,
      before: position,
      after: next.position,
    });
    position = next.position;
    history = next.history;
  }
  return { position, history, moves };
}

function startFor(seats: WordTilesSeatCount, actions: readonly string[]) {
  const first = actions[0];
  const layout = actionLayout(typeof first === 'string' ? first : '');
  return encodePosition(newPosition(seats, dictionaryKey(layout), layout));
}

function checkedLine(
  seats: WordTilesSeatCount,
  position: string,
  history: string,
  actions: readonly string[]
) {
  const recorded =
    actions.length > 0 || history === '' ? actions : history.split(' ');
  const line = replayLine(startFor(seats, recorded), recorded);
  if (line?.position !== position || (history && line.history !== history))
    return null;
  return line;
}

export function createWordTilesRules(seats: WordTilesSeatCount): GameRules {
  const initial = encodePosition(newPosition(seats, DEFAULT_LEXICON_KEY));
  const match = (text: string) => {
    const game = decodePosition(text);
    return game?.seats === seats && hasMatchInventory(game) ? game : null;
  };
  const active = (text: string) => match(text)?.ended === null;
  return {
    id: WORD_TILES_IDS[seats],
    family: WORD_TILES_FAMILY,
    sides: seatSides(seats),
    hands: wordTilesHands,
    prepare: prepareWordTiles,
    recognizes: (position) => match(position) !== null,
    initial: () => initial,
    configuration: settingsFor(seats),
    play: (position, action, history, actions) => {
      if (!active(position)) return null;
      const prior =
        history || actions.length
          ? checkedLine(seats, position, history, actions)?.history
          : '';
      if (prior === undefined) return null;
      const next = played(position, action, prior);
      return next === null
        ? null
        : {
            position: next.position,
            history: next.history,
            turn: next.turn,
            label: next.label,
            winner: next.winner,
            reason: next.reason,
          };
    },
    replay: (actions, ply) => {
      if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
        throw new Error('Invalid Word Tiles replay position');
      const line = replayLine(startFor(seats, actions), actions.slice(0, ply));
      if (line === null)
        throw new Error('Word Tiles cannot replay this action history');
      return line.position;
    },
    legal: (position) => (active(position) ? legalActions(position) : []),
    canWin: (position, side) =>
      seatOf(side, seats) !== null && active(position),
    moves: (position, history, actions) =>
      checkedLine(seats, position, history, actions)?.moves ?? [],
  };
}

export const WORD_TILES_RULES = {
  2: createWordTilesRules(2),
  3: createWordTilesRules(3),
  4: createWordTilesRules(4),
} as const;

export const wordTilesBots: GameBots = {
  difficulties: ['easy', 'medium', 'hard'],
  choose: (position, difficulty, random, hand) => {
    const decoded = decodeOrThrow(position);
    if (decoded.ended !== null) return null;
    if (decoded.pending)
      return pendingInvalid(decoded, requireLexicon(decoded.lexicon))
        ? 'challenge'
        : 'accept';
    if (hand === null) throw new Error('a Word Tiles bot needs its own rack');
    return chooseWordTilesProposal({
      position: decoded,
      hand,
      lexicon: requireLexicon(decoded.lexicon),
      difficulty,
      random,
    });
  },
};

export function wordTilesRecord(
  position: string,
  history: string,
  metadata: GameRecordMetadata
): string {
  const decoded = decodeOrThrow(position);
  const actions = history === '' ? [] : history.split(' ');
  return JSON.stringify({
    game: WORD_TILES_IDS[decoded.seats],
    ruleset: decoded.ruleset,
    lexicon: decoded.lexicon,
    metadata,
    scores: decoded.scores,
    actions,
    moves: WORD_TILES_RULES[decoded.seats]
      .moves(position, history, actions)
      .map((move) => move.label),
  });
}

export function wordTilesSideLabel(side: GameSide): string {
  return { white: 'Amber', black: 'Teal', red: 'Violet', blue: 'Coral' }[side];
}

function settingsFor(
  seats: WordTilesSeatCount
): NonNullable<GameRules['configuration']> {
  const start = (settings: string) =>
    encodePosition(newPosition(seats, dictionaryKey(settings), settings));
  return {
    apply: (text, choice) => {
      const game = decodePosition(text);
      if (!game || game.seats !== seats || start(game.ruleset) !== text)
        return null;
      const next = changeSetting(game.ruleset, choice);
      return next === null ? null : start(next);
    },
    restart: (text) => start(decodePosition(text)?.ruleset ?? 'r1'),
  };
}

function legalActions(text: string) {
  const position = decodePosition(text);
  if (position?.ended !== null) return [];
  return position.pending ? ['accept', 'challenge'] : ['pass'];
}
