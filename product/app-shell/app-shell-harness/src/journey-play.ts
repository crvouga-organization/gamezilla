import { expect } from 'bun:test';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import {
  expectMultiplayerWaiting,
  expectNoMultiplayerGame,
  tapFindOpponent,
} from '@product/app-shell-harness/multiplayer-journey';
import { chooseMultiplayerTimeControl } from '@product/app-shell-harness/multiplayer-time-control-gesture';
import { solveChessPuzzle } from '@product/app-shell-harness/puzzle-gestures';
import { expectPuzzlePlayable } from '@product/app-shell-harness/space-gestures';
import {
  readPuzzleOnBoard,
  readPuzzleState,
} from '@product/game-session-harness/puzzle-probe';
import { openPuzzleFeed } from '@product/game-session-harness/puzzle-screen';
import { Handles as H } from '@product/test-ids-shared/handles';
import { chess, type Device, device, newSpace } from './journey-app';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';
import { selectSpaceGameInMode } from './space-mode-gestures';

export function openPuzzles(d: Device): Transition {
  return [
    'Opens chess puzzles',
    ['App: Puzzles'],
    async () => {
      await d.w.s.apply(openPuzzleFeed, d.id, 'chess');
      await d.see(H.puzzleFeedPlayScreen);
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
        await d.ui.get(H.puzzleFeedSummary).attribute('data-outcome')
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
      via('Moves to another puzzle', 'Puzzles: Opening puzzles', async () => {
        await d.hit(H.puzzleFeedSummaryNext);
        await d.hidden(H.puzzleFeedSummary);
      }),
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
      await d.hit(H.spaceMode('multiplayer'));
      await selectSpaceGameInMode(d.ui, 'chess');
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
