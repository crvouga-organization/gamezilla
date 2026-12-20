import { expect } from 'bun:test';
import {
  readPuzzleOnBoard,
  readPuzzleState,
} from '@libs/game-session-harness-ts/puzzle-probe';
import { JOURNEY_WAIT_MS } from '@libs/runtime-harness-ts/journey-gestures';
import {
  expectMultiplayerWaiting,
  expectNoMultiplayerGame,
  tapFindOpponent,
} from '@libs/runtime-harness-ts/multiplayer-journey';
import { chooseMultiplayerTimeControl } from '@libs/runtime-harness-ts/multiplayer-time-control-gesture';
import { solveChessPuzzle } from '@libs/runtime-harness-ts/puzzle-gestures';
import { expectPuzzlePlayable } from '@libs/runtime-harness-ts/space-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import { chess, type Device, device, newSpace } from './journey-app';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';

export function openPuzzles(d: Device): Transition {
  return [
    'Opens chess puzzles',
    ['App: Puzzles'],
    async () => {
      await d.hit(H.gameChoice('puzzle'));
      await d.ui
        .get(H.chessPuzzleStart)
        .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
      await d.hit(H.chessPuzzleStart);
      await d.see(H.chessPuzzlePlayScreen);
    },
  ];
}

export async function solving(d: Device) {
  await expectPuzzlePlayable(d.ui);
  expect(await readPuzzleState(d.s, d.id)).toBe('solving');
  const id = await readPuzzleOnBoard(d.s, d.id);
  if (!id) throw new Error('No puzzle at the board');
  return id;
}
export function solve(d: Device): Transition {
  return [
    'Solves the puzzle',
    ['Puzzles: Solved'],
    async () => {
      await solveChessPuzzle(d.ui);
      expect(
        await d.ui.get(H.chessPuzzleSummary).attribute('data-outcome')
      ).toBe('solved');
    },
  ];
}
export async function firstPuzzle(w: AppWorld): Promise<Path> {
  const d = await device(w);
  let initial = '';
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      openPuzzles(d),
      via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
        initial = await solving(d);
      }),
      solve(d),
      via(
        'Moves to another puzzle within the allowance',
        'Puzzles: Opening puzzles',
        async () => {
          await d.hit(H.chessPuzzleSummaryNext);
          await d.hidden(H.chessPuzzleSummary);
        }
      ),
      via('The puzzle becomes ready', 'Puzzles: Solving', async () => {
        await solving(d);
      }),
    ],
    ends: {
      'Puzzles: Solving': async () => {
        expect(await solving(d)).not.toBe(initial);
      },
    },
  };
}
export function multiplayer(d: Device): Transition {
  return [
    'Opens multiplayer chess',
    ['App: Multiplayer'],
    async () => {
      await d.hit(H.gameChoice('multiplayer'));
      await d.ui.get('multiplayer-find').wait('visible', {
        timeoutMs: JOURNEY_WAIT_MS,
        visibleOr: ['multiplayer-waiting'],
      });
    },
  ];
}
export async function find(d: Device) {
  if (await d.ui.get('multiplayer-waiting').isVisible()) return;
  await chooseMultiplayerTimeControl(d.ui, '5+0');
  await tapFindOpponent(d.ui);
  await expectMultiplayerWaiting(d.ui);
}
export async function search(w: AppWorld): Promise<Path> {
  const d = await device(w);
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      multiplayer(d),
      via(
        'Finds an opponent as a guest',
        'Multiplayer: Finding an opponent',
        async () => {
          await find(d);
        }
      ),
    ],
    ends: {
      'Identity: Guest': d.guest,
      'Multiplayer: Finding an opponent': async () => {
        await expectMultiplayerWaiting(d.ui);
        await expectNoMultiplayerGame(d.ui);
      },
    },
  };
}
