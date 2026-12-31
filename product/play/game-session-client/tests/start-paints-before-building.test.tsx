import { afterEach, expect, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { useGameSessionChoices } from '@product/game-session-client/use-game-session-choices';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { render } from '@solidjs/testing-library';
import { createMemo, createSignal, flush } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';
import { over } from './frame-place-fixture';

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

async function nextTask(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
});

function mountChoices(options: { readonly synchronized?: boolean } = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  let current: GameSession | null = null;
  const sent: GameSessionChoice[] = [];
  let choices: ReturnType<typeof useGameSessionChoices> | undefined;

  function Host() {
    choices = useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'counting-race',
      current: () => current,
      latest: () => current,
      privateSetup: {
        has: () => false,
        draft: createMemo(() => ''),
        complete: () => true,
      },
      send: async (choice) => {
        sent.push(choice);
        if (choice.operation === 'create') {
          current = newGameSession({
            id: 'game-1',
            creator: 'alice',
            position: 'initial',
            mode: choice.mode,
          });
          return current.id;
        }
        if (current !== null && choice.operation === 'ready')
          current = { ...current, ready: ['white'] };
        if (current !== null && choice.operation === 'start')
          current = { ...current, status: 'active' };
        return null;
      },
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

test('starting a bot game paints between each setup step so no frame holds them all', async () => {
  const rig = mountChoices();

  const starting = rig.choices.startBots();
  flush();
  expect(rig.sent).toEqual([]);

  rig.paintThenRun();
  await nextTask();
  expect(rig.sent.map((choice) => choice.operation)).toEqual(['create']);

  rig.paintThenRun();
  await nextTask();
  expect(rig.sent.map((choice) => choice.operation)).toEqual([
    'create',
    'ready',
  ]);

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

test.each(['vs-human', 'vs-bot'] as const)(
  'a %s game keeps its board on screen while its result opens',
  (mode) => {
    const screen = paintedScreen();
    const [ended, setEnded] = createSignal(false);
    const view = mountFrame(
      () => (ended() ? over() : frameProps()),
      390,
      mode,
      { access: 'active', frame: screen.port }
    );
    cleanups.push(view.unmount);
    const boardsAfterPaints = (paints: number): number[] =>
      Array.from({ length: paints }, () => {
        screen.paint();
        view.clock.advance(50);
        flush();
        return view.queryAllByTestId('story-board').length;
      });
    expect(boardsAfterPaints(5).at(-1)).toBe(1);

    setEnded(true);
    flush();
    expect(boardsAfterPaints(20)).toEqual(Array.from({ length: 20 }, () => 1));
    expect(view.getByText('You lost')).toBeVisible();
  }
);
