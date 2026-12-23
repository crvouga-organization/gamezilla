import { afterEach, expect, test } from 'bun:test';
import { useGameSessionChoices } from '@libs/game-session-client-ts/use-game-session-choices';
import type { GameSessionChoice } from '@libs/game-session-shared-ts/game-session-choice';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { render } from '@solidjs/testing-library';
import { createMemo, flush } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
});

function applyChoice(
  current: GameSession | null,
  choice: GameSessionChoice
): { readonly next: GameSession | null; readonly id: string | null } {
  if (choice.operation === 'create') {
    const next = newGameSession({
      id: 'game-1',
      creator: 'alice',
      position: 'initial',
      mode: choice.mode,
    });
    return { next, id: next.id };
  }
  if (current !== null && choice.operation === 'ready') {
    return { next: { ...current, ready: ['white'] }, id: null };
  }
  if (current !== null && choice.operation === 'start') {
    return { next: { ...current, status: 'active' }, id: null };
  }
  return { next: current, id: null };
}

function mountChoices(options: { readonly synchronized?: boolean } = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  let current: GameSession | null = null;
  const sent: GameSessionChoice[] = [];
  let choices: ReturnType<typeof useGameSessionChoices> | undefined;

  function Host() {
    const draft = createMemo(() => '');
    choices = useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'counting-race',
      current: () => current,
      latest: () => current,
      privateSetup: {
        has: () => false,
        draft,
        complete: () => true,
      },
      send: (choice) =>
        new Promise((resolve) => {
          sent.push(choice);
          const result = applyChoice(current, choice);
          current = result.next;
          resolve(result.id);
        }),
    });
    return null;
  }

  const frame = options.synchronized === false ? undefined : screen.port;
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <Host />
    </ClockProvider>
  ));
  cleanups.push(view.unmount);
  flush();

  if (choices === undefined) throw new Error('choices did not mount');

  const paintThenRun = () => {
    screen.paint();
    clock.advance(0);
    flush();
  };

  return {
    choices,
    sent,
    current: () => current,
    unmount: view.unmount,
    paintThenRun,
  };
}

test('starting a bot game waits for the button tap to paint before creating the board', async () => {
  const rig = mountChoices();

  const starting = rig.choices.startBots();
  flush();
  expect(rig.sent).toEqual([]);

  rig.paintThenRun();
  await starting;
  expect(rig.sent.map((choice) => choice.operation)).toEqual([
    'create',
    'ready',
    'start',
  ]);
  expect(rig.current()?.status).toBe('active');
});

test('leaving before paint cancels a deferred game start without sending commands', async () => {
  const rig = mountChoices();

  const starting = rig.choices.startBots();
  flush();
  expect(rig.sent).toEqual([]);

  rig.unmount();
  rig.paintThenRun();
  await starting;
  expect(rig.sent).toEqual([]);
});

test('starting a bot game runs immediately when no paint-synchronized frame port is present', async () => {
  const rig = mountChoices({ synchronized: false });

  await rig.choices.startBots();
  expect(rig.sent.map((choice) => choice.operation)).toEqual([
    'create',
    'ready',
    'start',
  ]);
  expect(rig.current()?.status).toBe('active');
});

test('marking ready waits for the button tap to paint before committing setup', async () => {
  const rig = mountChoices();
  const created = rig.choices.choose({ operation: 'create', mode: 'vs-human' });
  rig.paintThenRun();
  await created;
  rig.sent.length = 0;

  const readying = rig.choices.ready();
  flush();
  expect(rig.sent).toEqual([]);

  rig.paintThenRun();
  await readying;
  expect(rig.sent.map((choice) => choice.operation)).toEqual(['ready']);
});

test('live seats paint before the game board is built', () => {
  const screen = paintedScreen();
  const view = mountFrame(() => frameProps(), 390, 'vs-human', {
    access: 'active',
    frame: screen.port,
  });
  cleanups.push(view.unmount);
  const paint = () => {
    screen.paint();
    view.clock.advance(0);
    flush();
  };
  paint();
  expect(view.getByTestId('game-session-seat-near')).toBeVisible();
  expect(view.queryByTestId('story-board')).toBeNull();
  paint();
  expect(view.getByTestId('story-board')).toBeDefined();
});
