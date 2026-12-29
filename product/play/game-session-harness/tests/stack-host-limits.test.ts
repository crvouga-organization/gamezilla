import { describe, expect, test } from 'bun:test';
import { isHostLimit } from '@platform/gherkin-shared/registry';
import { privacyTimePasses } from '@product/account-privacy-harness/privacy-actions';
import { playGameSessionHistory } from '@product/game-session-harness/game-session-history';
import { attemptHostPuzzleCommand } from '@product/game-session-harness/puzzle-room-probe';
import {
  queueBotDraw,
  queueRoomDraws,
} from '@product/game-session-harness/room-draws';
import {
  restoreDeviceSimulation,
  restoreSharedSimulation,
} from '@product/game-session-harness/simulation-fixtures';
import { fakeProductHarness } from './fake-product-harness';

function stackHarness(
  parts: {
    readonly path?: string;
    readonly chooseRoomDraws?: (
      topic: string,
      draws: readonly number[]
    ) => Promise<void>;
  } = {}
) {
  return fakeProductHarness({
    actors: new Map([
      ['alice', { currentPath: () => Promise.resolve(parts.path ?? '/') }],
    ]),
    session: {
      caps: new Set<string>(),
      ports: {
        http: { kind: 'stack' },
        ui: { kind: 'bun-webview' },
        sql: {},
        drainServerHttp: {},
        ...(parts.chooseRoomDraws && {
          chooseRoomDraws: parts.chooseRoomDraws,
        }),
      },
      waitForIdle: () => Promise.resolve(),
    },
    harness: { roomNode: {} },
  });
}

function keepPosition(position: string): string {
  return position;
}

function outcomeOf(run: () => unknown): Promise<unknown> {
  return Promise.resolve()
    .then(run)
    .then(
      () => null,
      (error: unknown) => error
    );
}

describe('the deal of a game on a stack host', () => {
  // regression: stack-room-draws-ignored
  test('a known deal goes to the room of the space the player is in', async () => {
    const chosen: unknown[] = [];
    const s = stackHarness({
      path: '/space/one?game=word-tiles',
      chooseRoomDraws: async (topic, draws) => {
        chosen.push({ topic, draws });
      },
    });
    await queueRoomDraws(s, 'alice', [0.25, 0.5]);
    expect(chosen).toEqual([{ topic: 'space:one', draws: [0.25, 0.5] }]);
  });

  // regression: under-way-game-room-deal
  test('a game with no prescribed draws leaves the deal to the stack room', async () => {
    expect(
      await outcomeOf(() => queueRoomDraws(stackHarness(), 'alice', []))
    ).toBeNull();
  });
});

describe('what a stack host cannot do ends the scenario as a host limit', () => {
  test('a stack without a way to choose draws, or a player outside a space, has no known deal', async () => {
    const chooseRoomDraws = () => Promise.resolve();
    for (const s of [
      stackHarness({ path: '/space/one' }),
      stackHarness({ path: '/games', chooseRoomDraws }),
    ])
      expect(
        isHostLimit(await outcomeOf(() => queueRoomDraws(s, 'alice', [0.5])))
      ).toBe(true);
  });

  test("what a stack's bot draws cannot be chosen from the test process", async () => {
    const outcome = await outcomeOf(() => queueBotDraw(stackHarness(), 0.5));
    expect(isHostLimit(outcome)).toBe(true);
  });

  // regression: wall-clock-privacy-time-passes
  test('days cannot pass on a wall clock', async () => {
    const outcome = await outcomeOf(() =>
      privacyTimePasses.act(stackHarness(), 30 * 86_400_000)
    );
    expect(isHostLimit(outcome)).toBe(true);
  });

  // regression: stack-history-has-no-room
  test("a history's moves cannot be sent to the stack room from the test process", async () => {
    const outcome = await outcomeOf(() =>
      playGameSessionHistory.act(stackHarness(), {
        spaceId: 'space-1',
        white: 'alice',
        black: 'bob',
        moves: ['e2e4'],
      })
    );
    expect(isHostLimit(outcome)).toBe(true);
  });

  // regression: stack-puzzle-command-has-no-room
  test('a puzzle command cannot be sent to the stack room from the test process', async () => {
    const outcome = await outcomeOf(() =>
      attemptHostPuzzleCommand.act(stackHarness(), 'alice', 'alice', 'hint')
    );
    expect(isHostLimit(outcome)).toBe(true);
  });

  // regression: stack-saved-game-rewrite
  test("a real browser's or the stack room's saved game cannot be rewritten", async () => {
    const device = await outcomeOf(() =>
      restoreDeviceSimulation(
        stackHarness(),
        { actor: 'alice', gameId: 'game-1' },
        keepPosition
      )
    );
    const room = await outcomeOf(() =>
      restoreSharedSimulation(stackHarness(), keepPosition)
    );
    expect(isHostLimit(device)).toBe(true);
    expect(isHostLimit(room)).toBe(true);
  });
});
