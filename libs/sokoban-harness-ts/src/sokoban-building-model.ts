import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { buildSokobanBoard } from './sokoban-building';
import type { SokobanHarness } from './sokoban-system';

const EMPTY = [
  ['', 'A', 'B', 'C'],
  ['1', 'floor', 'floor', 'floor'],
  ['2', 'floor', 'floor', 'floor'],
];
const FINISHED = [
  ['', 'A', 'B', 'C'],
  ['1', 'worker', 'crate', 'goal'],
  ['2', 'floor', 'floor', 'floor'],
];

const setupBoardBuilding = defineAction({
  name: 'setupBoardBuilding',
  act: (s: SokobanHarness, finished: boolean) =>
    buildSokobanBoard.act(s, finished ? FINISHED : EMPTY),
});

export const SOKOBAN_BUILDING_MODEL_ACTIONS = [setupBoardBuilding] as const;
