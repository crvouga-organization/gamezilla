import { chosen, nextPick } from '@libs/game-scenarios-harness-ts/draws';
import {
  cellNamed,
  nameOf,
  sizeOf,
} from '@libs/turn-game-scenarios-harness-ts/word-tiles-set';
import type { Placement } from '@libs/turn-game-scenarios-harness-ts/word-tiles-table';
import { placement } from '@libs/turn-game-scenarios-harness-ts/word-tiles-table';
import { requireLexicon } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import { generateMoves } from '@libs/word-tiles-shared-ts/word-tiles-moves';
import type { WordTilesPuzzle } from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import {
  rackTileIds,
  readPuzzle,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { replayRelay } from '@libs/word-tiles-shared-ts/word-tiles-relay';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Puzzle, PuzzleGuide } from './attempt';
import type { Refused } from './umpire';
import { refereeFor } from './umpire';

type Challenge = Pick<WordTilesPuzzle, 'board' | 'target'> & {
  readonly layout: string;
  readonly size: number;
  readonly racks: readonly string[];
  readonly knows: (word: string) => boolean;
};

type Leg = {
  readonly action: string;
  readonly board: string;
  readonly points: number;
};

type Relay = {
  readonly challenge: Challenge;
  readonly legs: readonly Leg[];
};

const REWIND = 'rewind';
const BLANK = '?';
const LETTERS = [...'AEIOSTRNDL'];
const JUNK = [REWIND, '', 'play:', 'pass', 'play:h8', 'play:h8=9', REWIND];
const SEARCH_BUDGET = 2_500;

function puzzleOf(definition: string): WordTilesPuzzle {
  const read = readPuzzle(definition);
  return present(
    read.valid ? read.value : null,
    `a readable puzzle: ${definition}`
  );
}

function challengeOf(definition: string): Challenge {
  const { ruleset, lexicon, board, rack, nextRacks, target } =
    puzzleOf(definition);
  const layout = present(ruleset.split('.')[0], 'the layout of the board');
  return {
    board,
    target,
    layout,
    size: sizeOf(layout),
    racks: [rack, ...(nextRacks ?? [])],
    knows: requireLexicon(lexicon).has,
  };
}

function lettersFrom(action: string, rack: string, size: number) {
  if (!action.startsWith('play:')) return null;
  const letters = action
    .slice('play:'.length)
    .split('.')
    .map((text) => {
      const [, name = '', at = '', letter = ''] =
        /^([a-u][1-9]\d?)=([0-6])([A-Z]?)$/.exec(text) ?? [];
      const cell = cellNamed(name, size);
      const tile = rack.charAt(at === '' ? rack.length : Number(at));
      const blank = tile === BLANK;
      if (cell === null || tile === '' || blank !== (letter !== ''))
        return null;
      return {
        cell,
        tile: Number(at),
        blank,
        letter: blank ? letter : tile,
      };
    })
    .filter((letter) => letter !== null);
  const whole = letters.length === action.split('.').length;
  const distinct = new Set(letters.map(({ tile }) => tile)).size;
  return whole && distinct === letters.length ? letters : null;
}

function placedOn(
  { layout, size, knows }: Challenge,
  board: string,
  rack: string,
  action: string
): Placement | Refused {
  const letters = lettersFrom(action, rack, size);
  if (letters === null) return { refused: ['action'] };
  const laid = placement({ board, layout, size }, letters);
  if (laid === null) return { refused: ['placement', 'action'] };
  return laid.words.every(knows) ? laid : { refused: ['words'] };
}

function played({ challenge, legs }: Relay, action: string): Relay | Refused {
  const { racks, board } = challenge;
  const single = racks.length === 1;
  if (!single && action === REWIND && legs.length > 0)
    return { challenge, legs: legs.slice(0, -1) };
  const earlier = single ? [] : legs;
  const rack = racks[earlier.length];
  if (rack === undefined) return { refused: ['finished'] };
  const from = earlier.at(-1)?.board ?? board;
  const laid = placedOn(challenge, from, rack, action);
  return 'refused' in laid
    ? laid
    : { challenge, legs: [...earlier, { ...laid, action }] };
}

function boardText({ challenge, legs }: Relay): string {
  return challenge.racks.length === 1
    ? legs.map(({ action, points }) => `${action} ${String(points)}`).join('')
    : legs.map(({ action }) => action).join(' ');
}

function isReached({ challenge: { racks, target }, legs }: Relay): boolean {
  const total = legs.reduce((sum, { points }) => sum + points, 0);
  return legs.length === racks.length && total >= target;
}

function shown(state: string): string {
  const saved: unknown = JSON.parse(state);
  if (typeof saved !== 'object' || saved === null) return state;
  if ('plays' in saved && Array.isArray(saved.plays))
    return saved.plays.join(' ');
  return 'played' in saved && 'score' in saved
    ? `${String(saved.played)} ${String(saved.score)}`
    : state;
}

function tableAt(puzzle: WordTilesPuzzle, state: string) {
  if (puzzle.nextRacks === undefined)
    return { board: puzzle.board, rack: puzzle.rack };
  const relay = replayRelay(puzzle, state);
  const { board, racks, moves } = present(
    relay.valid ? relay.value : null,
    'a relay that can be replayed'
  );
  return { board, rack: racks[moves.length] ?? puzzle.rack };
}

function foundPlay(
  puzzle: WordTilesPuzzle,
  state: string,
  pick: number
): string {
  const { board, rack } = tableAt(puzzle, state);
  const tiles = rackTileIds(rack);
  const { moves } = generateMoves({
    board,
    ruleset: puzzle.ruleset,
    rack: tiles,
    trie: requireLexicon(puzzle.lexicon).trie,
    budget: SEARCH_BUDGET,
    maxMoves: 60,
  });
  if (moves.length === 0) return REWIND;
  const size = Math.sqrt(board.length);
  const entries = chosen(moves, pick).tiles.map(
    ({ cell, tile, assigned }) =>
      `${nameOf(cell, size)}=${String(tiles.indexOf(tile))}${assigned ?? ''}`
  );
  return `play:${entries.join('.')}`;
}

function altered(play: string, pick: number): string {
  const entries = play.slice('play:'.length).split('.');
  const other = nextPick(pick);
  const changes: readonly (() => readonly string[])[] = [
    () => [...entries].reverse(),
    () => entries.slice(0, -1),
    () => entries.map((entry) => entry.replace(/^[a-u]/, 'a')),
    () => entries.map((entry) => entry.replace(/=\d/, `=${String(pick % 7)}`)),
    () =>
      entries.map((entry) => entry.replace(/[A-Z]$/, chosen(LETTERS, other))),
    () => [...entries, ...entries.slice(0, 1)],
  ];
  return `play:${chosen(changes, other)().join('.')}`;
}

function stray(
  { definition, witness }: Puzzle,
  state: string,
  pick: number
): string {
  const kind = nextPick(pick) % 8;
  if (kind === 0) return chosen(JUNK, pick);
  const play =
    kind < 3
      ? chosen(witness, pick)
      : foundPlay(puzzleOf(definition), state, pick);
  return kind % 2 === 0 ? altered(play, pick) : play;
}

export const WORD_TILES_GUIDE: PuzzleGuide = {
  stray,
  referee: refereeFor<Relay>({
    basis:
      'specs/word-tiles/word-tiles-challenges.feature, word-tiles-words.feature and word-tiles-scores.feature',
    open: (definition) => ({ challenge: challengeOf(definition), legs: [] }),
    play: played,
    board: boardText,
    solved: isReached,
    shown,
  }),
};
