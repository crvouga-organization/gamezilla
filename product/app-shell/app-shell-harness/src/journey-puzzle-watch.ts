import { expect } from 'bun:test';
import { joinFromLink } from '@product/app-shell-harness/space-gestures';
import { playNextSolutionMove } from '@product/chess-puzzle-harness/chess-actions';
import {
  readPuzzleBoardPosition,
  readPuzzleWatch,
} from '@product/game-session-harness/puzzle-probe';
import { waitSolverMayMove } from '@product/game-session-harness/puzzle-screen';
import { stopSpace } from '@product/spaces-harness/space-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { chess, type Device, device, newSpace } from './journey-app';
import { openPuzzles, solving } from './journey-play';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';

const board = (d: Device) => readPuzzleBoardPosition(d.s, d.id);
function resumeWatchingUntilClose(
  d: Device,
  guest: string,
  watching: () => Promise<void>
): Transition[] {
  const w = d.w;
  return [
    via(
      'Connection returns to the open space',
      'Puzzles: Watching',
      async () => {
        await w.s.apply(restoreActorConnection, guest);
        await watching();
        await w.s.advanceTime(1200);
        const latest = await board(d);
        await w.s.until((s) => readPuzzleBoardPosition(s, guest), {
          pred: (fen) => fen !== null && fen === latest,
          maxMs: 15000,
        });
      }
    ),
    via('SpaceEnded', 'App: Stopped space', async () => {
      await w.s.apply(stopSpace, d.id);
      await (await device(w, guest)).see(H.spaceStopped);
    }),
    via('Returns to Spaces', 'App: Spaces', async () => {
      const spectator = await device(w, guest);
      await spectator.hit(H.spaceStoppedBack);
      await spectator.see(H.spaceStart);
    }),
  ];
}

export async function watch(w: AppWorld): Promise<Path> {
  const d = await device(w);
  const guest = 'guest';
  const watching = async () => {
    await w.s.until((s) => readPuzzleWatch(s, guest), {
      pred: (v) => v?.spectating === true,
      maxMs: 15000,
    });
  };
  let before: string | null = null;
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      openPuzzles(d),
      via('Joins to watch the host’s puzzle', 'Puzzles: Watching', async () => {
        await solving(d);
        await waitSolverMayMove(d.s, d.id);
        await w.s.advanceTime(1200);
        before = await board(d);
        expect(before).toBeTruthy();
        await w.journey.openGuest(await w.journey.spaceLink());
        await w.journey.actAsGuest('join', joinFromLink);
        await watching();
        await w.s.until((s) => readPuzzleBoardPosition(s, guest), {
          pred: (fen) => fen === before,
          maxMs: 15000,
        });
      }),
      via(
        'The watcher loses connection',
        'Puzzles: Stale watched board',
        async () => {
          await w.s.apply(partition, guest);
          await w.s.apply(playNextSolutionMove, d.id);
          expect(await board(d)).not.toBe(before);
          expect(await readPuzzleBoardPosition(d.s, guest)).toBe(before);
        }
      ),
      ...resumeWatchingUntilClose(d, guest, watching),
    ],
    ends: {
      'Spaces: Lobby': async () => {
        const spectator = await device(w, guest);
        await spectator.see(H.spaceStart);
        await spectator.hidden(H.spaceStopped);
      },
    },
  };
}
