import {
  type ContentHarness,
  type ContentHarnessGame,
  contentDefinition,
} from '@libs/game-puzzle-harness-ts/content-system';
import { createContentApp } from '@libs/game-puzzle-harness-ts/example-app';
import type { ExampleRules } from '@libs/game-puzzle-harness-ts/example-app-rules';
import { sokobanGameClient } from '@libs/sokoban-client-ts/sokoban-game-client';
import { initialSokobanDefinition } from '@libs/sokoban-shared-ts/sokoban-board-edits';
import { sokobanWarehousePacks } from '@libs/sokoban-shared-ts/sokoban-catalog';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { sokobanStarterPack } from '@libs/sokoban-shared-ts/sokoban-starter-pack';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type {
  BundledPuzzlePack,
  PuzzleContent,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { SOKOBAN_ACTIONS } from './sokoban-action-list';
import { SAVED_SOKOBAN } from './sokoban-invariants';

function sokobanContentFor(rules: ExampleRules): PuzzleContent {
  return {
    ...sokobanPuzzleContent,
    get rulesVersion() {
      return sokobanPuzzleContent.rulesVersion + rules.version - 1;
    },
  };
}

const FIXTURE_PUZZLES = 3;

function firstPuzzles(pack: BundledPuzzlePack): BundledPuzzlePack {
  return { ...pack, puzzles: pack.puzzles.slice(0, FIXTURE_PUZZLES) };
}

function shippedPacks(): readonly BundledPuzzlePack[] {
  const warehouse = sokobanWarehousePacks[0];
  return [
    sokobanStarterPack,
    ...(warehouse === undefined ? [] : [firstPuzzles(warehouse)]),
  ];
}

const client = sokobanGameClient.puzzleContent;
if (client === undefined) throw new Error('Sokoban registers no puzzle client');

const SOKOBAN_GAME: ContentHarnessGame = {
  id: 'sokoban',
  title: 'Sokoban',
  client,
  content: sokobanContentFor,
  packs: shippedPacks,
  app: (content) =>
    createContentApp([
      { id: 'sokoban', content, sample: initialSokobanDefinition() },
    ]),
};

export type SokobanHarness = ContentHarness;

const content = contentDefinition(SOKOBAN_GAME, SOKOBAN_ACTIONS, {
  name: 'sokoban',
  id: 'games/sokoban/workspace',
  title: 'Sokoban building, proof, saved play and pack progress',
  sources: [
    'libs/sokoban-harness-ts',
    'libs/sokoban-client-ts',
    'libs/sokoban-shared-ts',
    'libs/game-puzzle-harness-ts',
    'libs/game-puzzle-shared-ts',
  ],
  simulation:
    'Uses the mounted builder and player, local storage and an in-process sync server. Ships the full starter pack and three puzzles from the first warehouse pack.',
});
export const SOKOBAN = {
  ...content,
  invariants: [...content.invariants, SAVED_SOKOBAN],
};
export const SOKOBAN_TARGET = systemTarget(SOKOBAN);
