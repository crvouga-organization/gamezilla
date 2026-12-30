import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  BundledPuzzlePack,
  PuzzlePacks,
} from '@platform/turn-game-shared/game-puzzle-packs';
import {
  type ContentHarness,
  type ContentHarnessGame,
  contentDefinition,
} from '@product/game-puzzle-harness/content-system';
import { createContentApp } from '@product/game-puzzle-harness/example-app';
import type { ExampleRules } from '@product/game-puzzle-harness/example-app-rules';
import { sokobanGameClient } from '@product/sokoban-client/sokoban-game-client';
import { initialSokobanDefinition } from '@product/sokoban-shared/sokoban-board-edits';
import { sokobanPuzzlePacks } from '@product/sokoban-shared/sokoban-puzzle-packs';
import { sokobanWarehousePacks } from '@product/sokoban-shared/sokoban-seed-packs';
import { sokobanStarterPack } from '@product/sokoban-shared/sokoban-starter-pack';
import { fireEvent } from '@solidjs/testing-library';
import { SOKOBAN_ACTIONS } from './sokoban-action-list';
import { SAVED_SOKOBAN } from './sokoban-invariants';

function sokobanContentFor(rules: ExampleRules): PuzzlePacks {
  return {
    ...sokobanPuzzlePacks,
    get rulesVersion() {
      return sokobanPuzzlePacks.rulesVersion + rules.version - 1;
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

const client = sokobanGameClient.puzzlePacks;
if (client === undefined) throw new Error('Sokoban registers no puzzle client');

const SOKOBAN_GAME: ContentHarnessGame = {
  positionExample: {
    definition: JSON.stringify({
      format: 1,
      rows: ['######', '#@ $.#', '######'],
    }),
    initial: JSON.stringify({
      worker: [1, 1],
      crates: [[3, 1]],
      moves: 0,
      pushes: 0,
    }),
    action: 'r',
    state: JSON.stringify({
      worker: [2, 1],
      crates: [[3, 1]],
      moves: 1,
      pushes: 0,
    }),
    control: 'sokoban-board',
    play: (_s, view) => {
      fireEvent.keyDown(view.getByTestId('sokoban-board'), {
        key: 'ArrowRight',
      });
    },
  },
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
    'product/games/sokoban/sokoban-harness',
    'product/games/sokoban/sokoban-client',
    'product/games/sokoban/sokoban-shared',
    'product/play/game-puzzle-harness',
    'product/play/game-puzzle-shared',
  ],
  simulation:
    'Uses the mounted builder and player, local storage and an in-process sync server. Ships the full starter pack and three puzzles from the first warehouse pack.',
});
export const SOKOBAN = {
  ...content,
  prepare: async () => {
    await sokobanGameClient.preloadMenu();
  },
  invariants: [...content.invariants, SAVED_SOKOBAN],
};
export const SOKOBAN_TARGET = systemTarget(SOKOBAN);
