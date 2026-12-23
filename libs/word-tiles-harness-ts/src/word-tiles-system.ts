import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import type { SystemDefinition } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { TABLE_INVARIANTS } from './table-invariants';
import {
  challengePublished,
  challengeSolved,
  disputePlay,
  exchangeTiles,
  openChallenge,
  passTurn,
  placeTiles,
  placeWord,
  publishChallenge,
  startTable,
  tableOf,
  type WordTilesTable,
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
  sources: ['libs/word-tiles-harness-ts', 'libs/word-tiles-shared-ts'],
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
