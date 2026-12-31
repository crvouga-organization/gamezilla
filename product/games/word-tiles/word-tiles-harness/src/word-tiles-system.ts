import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import type { WordTilesTable } from './seating';
import { TABLE_INVARIANTS } from './table-invariants';
import {
  challengePublished,
  challengeSolved,
  openChallenge,
} from './table-reads';
import {
  disputePlay,
  exchangeTiles,
  passTurn,
  placeTiles,
  placeWord,
  publishChallenge,
  startTable,
  tableOf,
} from './word-tiles-table';

const wordTilesTableSystem = defineSystem<WordTilesTable>({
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

export const WORD_TILES_TABLE: SystemDefinition<WordTilesTable> = {
  id: 'games/word-tiles/challenges',
  title: 'Word Tiles deals, turns and one-move challenges',
  domain: 'gameplay',
  sources: [
    'product/games/word-tiles/word-tiles-harness',
    'product/games/word-tiles/word-tiles-shared',
  ],
  mechanisms: ['invariant'],
  simulation:
    'Uses the shipped authority, lexicon, moves and challenge rules with explicit deals. There is no room, transport or rendered board.',
  system: wordTilesTableSystem,
  invariants: TABLE_INVARIANTS,
  observe: (s) => ({
    turn: decodePosition(s.position)?.turn ?? null,
    board: decodePosition(s.position)?.board.replaceAll('.', '').length ?? null,
    challenge: s.challenge !== null,
    solved: challengeSolved(s),
    published: challengePublished(s),
    score: s.last?.score ?? null,
    refusal: s.refusal,
  }),
  maxSteps: 16,
};

export const WORD_TILES_TABLE_TARGET = systemTarget(WORD_TILES_TABLE);
