import { resolveProposal } from '@libs/word-tiles-shared-ts/word-tiles-authority';
import {
  cellName,
  parseCell,
  sizeFor,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  decodeHidden,
  encodeHidden,
  type HiddenState,
  parseHand,
} from '@libs/word-tiles-shared-ts/word-tiles-hidden';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
  requireLexicon,
} from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import { playEncoded } from '@libs/word-tiles-shared-ts/word-tiles-play';
import {
  decodePosition,
  EMPTY_BOARD,
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  encodePuzzle,
  puzzleProgress,
  readPuzzle,
  wordTilesPuzzleContent,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import {
  RULESET,
  WORD_TILES_SEATS,
  type WordTilesSeatCount,
} from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
import {
  BLANK,
  TILES,
  tileSymbol,
} from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { replayPuzzleEvidence } from '@pkgs/turn-game-shared-ts/puzzle-content';

export type WordTilesTable = {
  position: string;
  hidden: string;
  lastActor: string | null;
  refusal: string | null;
  last: { readonly score: number; readonly words: readonly string[] } | null;
  challenge: {
    definition: string;
    state: string;
    published: boolean;
  } | null;
};

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;

await loadLexicon(DEFAULT_LEXICON_KEY);

type TableSetup = {
  readonly layout?: string;
  readonly racks: readonly string[];
  readonly words?: readonly (readonly [string, 'across' | 'down', string])[];
  readonly bag?: number;
  readonly scores?: readonly number[];
  readonly scoreless?: number;
  readonly turn?: number;
};

function idsOf(letters: string, taken: Set<number>): number[] {
  return Array.from(letters).map((symbol) => {
    const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
    if (tile === undefined) throw new Error(`no ${symbol} tile is left`);
    taken.add(tile.id);
    return tile.id;
  });
}

function boardWith(words: TableSetup['words'], size: number): string {
  const cells = '.'.repeat(size * size).split('');
  for (const [start, direction, letters] of words ?? []) {
    const first = parseCell(start, size);
    if (first === null) throw new Error(`no square ${start}`);
    for (const [n, letter] of Array.from(letters).entries()) {
      cells[first + n * (direction === 'across' ? 1 : size)] = letter;
    }
  }
  return cells.join('');
}

function seatCountOf(count: number): WordTilesSeatCount {
  if (count === 2 || count === 3 || count === 4) return count;
  throw new RangeError(`a word tiles table seats 2 to 4 players, got ${count}`);
}

function fillOuterRows(layout: string, ids: readonly number[]) {
  const cells = Array.from(layout);
  for (const [index, id] of ids.entries()) {
    const offset = Math.floor(index / 2);
    const cell = index % 2 === 0 ? offset : cells.length - offset - 1;
    if (cells[cell] !== '.')
      throw new Error('The reserved tile overlaps a fixture word');
    const symbol = tileSymbol(id);
    cells[cell] = symbol === BLANK ? 'a' : symbol;
  }
  return cells.join('');
}

function tableOf(setup: TableSetup): WordTilesTable {
  const seats = seatCountOf(setup.racks.length);
  const taken = new Set<number>();
  const racks = setup.racks.map((letters) => idsOf(letters, taken));
  const board = boardWith(setup.words, sizeFor(setup.layout ?? 'r1'));
  const onBoard = idsOf(
    board.replaceAll('.', '').replace(/[a-z]/g, BLANK),
    taken
  );
  const rest = TILES.map((t) => t.id).filter((id) => !taken.has(id));
  const keep = setup.bag ?? rest.length;
  const hidden: HiddenState = {
    racks,
    bag: rest.slice(0, keep),
    board: [...onBoard, ...rest.slice(keep)],
    rng: [11, 22, 33, 44],
  };
  const position: WordTilesPosition = {
    ...newPosition(seats, DEFAULT_LEXICON_KEY, setup.layout),
    board: fillOuterRows(board, rest.slice(keep)),
    racks: racks.map((rack) => rack.length),
    bag: hidden.bag.length,
    scores: setup.scores ?? racks.map(() => 0),
    scoreless: setup.scoreless ?? 0,
    turn: setup.turn ?? 0,
  };
  return {
    position: encodePosition(position),
    hidden: encodeHidden(hidden),
    lastActor: null,
    refusal: null,
    last: null,
    challenge: null,
  };
}

function seatOf(actor: string): number {
  const seat = PEOPLE.indexOf(actor);
  if (seat < 0) throw new Error(`${actor} has no seat`);
  return seat;
}

function hiddenOf(s: WordTilesTable): HiddenState {
  const position = present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  );
  return present(
    decodeHidden(s.hidden, position.seats),
    'decodeHidden(s.hidden, position.seats)'
  );
}

function rackTiles(
  s: WordTilesTable,
  actor: string,
  letters: string
): number[] {
  const rack = [...(hiddenOf(s).racks[seatOf(actor)] ?? [])];
  return Array.from(letters).map((symbol) => {
    const at = rack.findIndex((id) => TILES[id]?.symbol === symbol);
    if (at < 0) return -1;
    const tileId = rack.splice(at, 1)[0];
    return present(tileId, 'removed rack tile');
  });
}

function decide(s: WordTilesTable, actor: string, proposal: string): void {
  s.lastActor = actor;
  s.refusal = null;
  s.last = null;
  const position = present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  );
  if (position.ended !== null) {
    s.refusal = 'the game is over';
    return;
  }
  if (WORD_TILES_SEATS[position.turn] !== WORD_TILES_SEATS[seatOf(actor)]) {
    s.refusal = 'not your turn';
    return;
  }
  const resolution = resolveProposal(
    s.position,
    proposal,
    s.hidden,
    requireLexicon(position.lexicon)
  );
  if (!resolution.ok) {
    s.refusal = resolution.refusal;
    return;
  }
  const played = playEncoded(s.position, resolution.action);
  if (played === null) throw new Error('the rules refused an accepted action');
  s.position = played.position;
  s.hidden = resolution.hidden;
  const score = played.played.score;
  s.last =
    score === null
      ? null
      : { score: score.total, words: score.words.map((w) => w.word) };
}

export type Placement = {
  readonly letter: string;
  readonly square: string;
  readonly as?: string;
};

function wordPlacements(
  table: WordTilesTable,
  word: string,
  span: {
    readonly from: string;
    readonly to: string;
    readonly blankAs?: string;
  }
): readonly Placement[] {
  const board = present(
    decodePosition(table.position),
    'decodePosition(table.position)'
  ).board;
  const size = Math.sqrt(board.length);
  const first = parseCell(span.from, size);
  const last = parseCell(span.to, size);
  if (first === null || last === null) throw new Error('no such square');
  const step = last - first >= size ? size : 1;

  return Array.from(word).flatMap((letter, n) => {
    const cell = first + n * step;
    if (board[cell] !== '.') return [];
    const square = cellName(cell, size);
    return span.blankAs === letter
      ? [{ letter: BLANK, square, as: letter }]
      : [{ letter, square }];
  });
}

export const startTable = defineAction({
  name: 'startWordTilesTable',
  act: (s: WordTilesTable, setup: TableSetup) => {
    Object.assign(s, tableOf(setup));
  },
});

function placeTilesAs(
  s: WordTilesTable,
  actor: string,
  placements: readonly Placement[]
): void {
  const tiles = rackTiles(s, actor, placements.map((p) => p.letter).join(''));
  const entries = placements.map(
    (p, n) => `${p.square}=${tiles[n] === -1 ? 999 : tiles[n]}${p.as ?? ''}`
  );
  decide(s, actor, `play:${entries.join('.')}`);
}

export const placeTiles = defineAction({
  name: 'placeWordTiles',
  act: placeTilesAs,
});

export const placeWord = defineAction({
  name: 'placeWordTilesWord',
  act: (
    s: WordTilesTable,
    actor: string,
    word: string,
    span: {
      readonly from: string;
      readonly to: string;
      readonly blankAs?: string;
    }
  ) => {
    const placements = wordPlacements(s, word, span);
    if (s.challenge !== null) {
      s.lastActor = actor;
      playChallengeTiles(s, placements);
      return;
    }
    placeTilesAs(s, actor, placements);
  },
});

export const disputePlay = defineAction({
  name: 'disputeWordTilesPlay',
  act: (s: WordTilesTable, actor: string) => decide(s, actor, 'challenge'),
});
export const passTurn = defineAction({
  name: 'passWordTilesTurn',
  act: (s: WordTilesTable, actor: string) => decide(s, actor, 'pass'),
});

export const exchangeTiles = defineAction({
  name: 'exchangeWordTiles',
  act: (s: WordTilesTable, actor: string, letters: string) => {
    let tiles = rackTiles(s, actor, letters);
    if (tiles.includes(-1))
      tiles = hiddenOf(s)
        .racks.flat()
        .filter((id) => letters.includes(TILES[id]?.symbol ?? ''))
        .slice(0, letters.length);
    decide(s, actor, `swap:${tiles.join('.')}`);
  },
});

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
  for (let n = 0; n < count; n++) word += board[first + n * step] ?? '';
  return word;
}

export function boardLetters(s: WordTilesTable): string {
  return present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  ).board.replaceAll('.', '');
}

export const openChallenge = defineAction({
  name: 'openWordTilesChallenge',
  act: (s: WordTilesTable, rack: string, target: number) => {
    const definition = encodePuzzle({
      ruleset: RULESET.id,
      lexicon: DEFAULT_LEXICON_KEY,
      board: EMPTY_BOARD,
      rack,
      target,
    });
    const start = wordTilesPuzzleContent.rules.initial(definition);
    if (!start.accepted) throw new Error('the challenge cannot start');
    s.challenge = { definition, state: start.state, published: false };
    s.refusal = null;
    s.last = null;
  },
});

function challengeAction(
  s: WordTilesTable,
  placements: readonly Placement[]
): string {
  const read = readPuzzle(s.challenge?.definition ?? '');
  const rack = read.valid ? Array.from(read.value.rack) : [];
  return `play:${placements
    .map((p) => {
      const index = rack.findIndex((tile) => tile === p.letter);
      rack[index] = '';
      return `${p.square}=${index}${p.as ?? ''}`;
    })
    .join('.')}`;
}

function playChallengeTiles(
  s: WordTilesTable,
  placements: readonly Placement[]
): void {
  const challenge = s.challenge;
  if (challenge === null) throw new Error('no challenge');
  const change = wordTilesPuzzleContent.rules.apply(
    challenge.definition,
    challenge.state,
    challengeAction(s, placements)
  );
  s.refusal = change.accepted ? null : (change.issues[0]?.code ?? 'refused');
  if (change.accepted) {
    challenge.state = change.state;
    const progress = puzzleProgress(change.state);
    s.last = { score: progress.score ?? 0, words: [] };
  }
}

export const publishChallenge = defineAction({
  name: 'publishWordTilesChallenge',
  act: (
    s: WordTilesTable,
    word: string,
    span: { readonly from: string; readonly to: string }
  ) => {
    const placements = wordPlacements(s, word, span);
    const challenge = s.challenge;
    if (challenge === null) throw new Error('no challenge');
    const replay = replayPuzzleEvidence(
      wordTilesPuzzleContent.rules,
      challenge.definition,
      [challengeAction(s, placements)]
    );
    const check = replay.valid
      ? wordTilesPuzzleContent.validatePublication?.(
          challenge.definition,
          replay.evidence
        )
      : replay;
    challenge.published = check?.valid === true;
    s.lastActor = 'alice';
    s.refusal = challenge.published ? null : 'witness';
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
    wordTilesPuzzleContent.rules.complete(challenge.definition, challenge.state)
  );
}

export const wordTilesTableSystem = defineSystem<WordTilesTable>({
  name: 'word-tiles-table',
  create: () => tableOf({ racks: ['CATDOGS', 'EEEEEEE'] }),
  runtimes: [
    defineRuntime({
      name: 'virtual',
      default: true,
      create: () => virtualTimeRuntime(),
    }),
  ],
  actions: [
    startTable,
    placeTiles,
    placeWord,
    passTurn,
    disputePlay,
    exchangeTiles,
    openChallenge,
    publishChallenge,
  ],
});
