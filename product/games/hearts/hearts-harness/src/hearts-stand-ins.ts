import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { operateGameSessionControls } from '@product/game-session-harness/game-session-controls';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import {
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { currentHeartsGame, type HeartsView, heartsView } from './hearts-view';

export const CATCH_UP_MS = 30_000;
const STAND_IN_WAIT_MS = 300_000;
export const WAIT_STEP_MS = 500;
const STAND_IN_POLLS = STAND_IN_WAIT_MS / WAIT_STEP_MS;

export async function waitForStandIn(
  s: ProductHarness,
  observer: string,
  holds: (view: HeartsView) => boolean,
  description: string
): Promise<void> {
  let seen: HeartsView | null = null;
  for (let poll = 0; poll <= STAND_IN_POLLS; poll += 1) {
    seen = await heartsView(s, observer);
    if (holds(seen)) return;
    if (poll === STAND_IN_POLLS) break;
    await s.session.advanceTime(WAIT_STEP_MS);
    await s.harness.drainServerFetch();
  }
  const last =
    seen === null
      ? 'nothing'
      : JSON.stringify({
          standIns: seen.standIns,
          committed: seen.committed,
          moves: seen.screen.current?.moves.length,
          status: seen.screen.current?.status,
          error: seen.screen.error,
        });
  throw new Error(
    `Hearts: ${description} never happened; ${observer} saw ${last}`
  );
}

export async function backOnline(
  s: ProductHarness,
  person: string
): Promise<void> {
  await Promise.resolve(restoreActorConnection.act(s, person));
  await pollUntil(
    s,
    async () =>
      (await readGameSessionScreen(s, person))?.connected === true
        ? true
        : null,
    { maxMs: CATCH_UP_MS, stepMs: 10, description: `${person} reconnects` }
  );
}

export const letStandInPass = scenarioAction({
  name: 'letStandInPass',
  act: (s, observer: string, side: GameSide) =>
    waitForStandIn(
      s,
      observer,
      (view) => view.seats[side]?.facts.includes('Choosing') === false,
      `${side}'s stand-in passing`
    ),
});

export const letStandInPlay = scenarioAction({
  name: 'letStandInPlay',
  act: async (s, observer: string, side: GameSide) => {
    const game = await currentHeartsGame(s, observer);
    if (game.turn !== side) throw new Error(`it is not ${side}'s turn`);
    const moves = game.moves.length;
    await waitForStandIn(
      s,
      observer,
      (view) => (view.screen.current?.moves.length ?? 0) > moves,
      `${side}'s stand-in card`
    );
  },
});

export const stayOffline = scenarioAction({
  name: 'stayOffline',
  act: async (s, person: string, ms: number) => {
    await Promise.resolve(partition.act(s, person));
    await s.session.advanceTime(ms);
    await s.harness.drainServerFetch();
  },
});

export const comeBackOnline = scenarioAction({
  name: 'comeBackOnline',
  act: backOnline,
});

export const takeBackHeartsSide = scenarioAction({
  name: 'takeBackHeartsSide',
  act: (s, actor: string) =>
    operateGameSessionControls(s, actor, { operation: 'reclaim' }),
});
