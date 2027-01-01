import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PracticeJourney } from '@product/game-menu-client/game-menu-catalog.example';
import { createConfirmedSimulationFixture } from '@product/game-session-client/game-frame-table.example';
import { PongBoard } from '@product/pong-client/pong-board';
import { PongBoardView } from '@product/pong-client/pong-board-view';
import { pongBoardOf } from '@product/pong-client/pong-frame';
import { pongGameClient } from '@product/pong-client/pong-game-client';
import { cpuRound } from '@product/pong-client/pong-return.example';
import { PongRetryTable } from '@product/pong-client/pong-return-stage.example';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Loading } from 'solid-js';
import { renderOnDevice } from './render';

afterEach(cleanup);

function practiceClock() {
  let handle = 0;
  let now = 0;
  const active = new Map<number, () => void>();
  const cancel = (id: unknown) => {
    if (typeof id === 'number') active.delete(id);
  };
  const timer = (run: () => void) => {
    active.set(++handle, run);
    return handle;
  };
  const timers = {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: timer,
    clearInterval: cancel,
  };
  return {
    clock: { now: () => now },
    timers,
    frame: {
      request: (draw: (at: number) => void) => {
        const id = timer(() => {
          cancel(id);
          draw(now);
        });
        return id;
      },
      cancel,
    },
    pending: () => active.size,
    advance(ticks = 150) {
      flush();
      for (let i = 0; i < ticks; i++) {
        now += 17;
        for (const run of Array.from(active.values())) run();
        flush();
      }
    },
  };
}

function participant(side: 'white' | 'black', initial: string) {
  const [position, setPosition] = createSignal(initial);
  const [final, setFinal] = createSignal<string>();
  const [active, setActive] = createSignal(true);
  const [replay, setReplay] = createSignal(false);
  const onInput = mock((_side: string, _input: unknown) => undefined);
  const onRelease = mock(() => undefined);
  const onAction = mock(() => undefined);
  const live = {
    sides: [side] as const,
    paused: false,
    stale: false,
    onInput,
    onRelease,
  };
  return {
    setPosition,
    setFinal,
    setActive,
    setReplay,
    onInput,
    onRelease,
    onAction,
    Board: () => (
      <PongBoard
        position={position()}
        finalPosition={final()}
        orientation={side}
        simulation={active() ? live : undefined}
        interactive={active()}
        replay={replay()}
        testId="pong"
        sound={false}
        syncKey={0}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        onAction={onAction}
      />
    ),
  };
}

function mounted(
  options: {
    side?: 'white' | 'black';
    choices?: readonly string[];
    paint?: boolean;
  } = {}
) {
  const side = options.side ?? 'white';
  const frames = cpuRound(options);
  const feed = createConfirmedSimulationFixture(side);
  const clock = practiceClock();
  const last = present(frames.pop(), 'final position');
  const board = participant(side, present(frames[0], 'opener').position);
  const view = renderOnDevice(() => (
    <ClockProvider
      clock={clock.clock}
      timers={clock.timers}
      frame={options.paint ? clock.frame : undefined}
    >
      <TaskContext scope="application" viewport={{ width: 390, height: 844 }}>
        <PracticeJourney game={pongGameClient}>
          <feed.Provider>
            <board.Board />
          </feed.Provider>
        </PracticeJourney>
      </TaskContext>
    </ClockProvider>
  ));
  expect(feed.observing()).toBeTrue();
  for (const frame of frames) feed.send(frame);
  expect(screen.queryByTestId('pong-retry-open')).toBeNull();
  feed.send(last);
  board.setPosition(last.position);
  board.setFinal(last.position);
  flush();
  expect(screen.queryByTestId('pong-retry-open')).toBeNull();
  board.setActive(false);
  flush();
  return { feed, clock, view, ...board, finalPosition: last.position };
}

async function open() {
  const button = screen.getByRole('button', {
    name: 'Retry your last missed return',
  });
  button.focus();
  button.click();
  const court = await screen.findByTestId('pong-retry');
  expect(screen.getByText(/Private practice/)).toBeVisible();
  return { button, court };
}

const feedback = () => screen.getByTestId('pong-retry-feedback');
const again = () => screen.getByRole('button', { name: 'Try again' }).click();
const close = () =>
  screen.getByRole('button', { name: 'Back to results' }).click();

test('the real control surface can miss, retry and return, leaving the live game and its result alone', async () => {
  const run = mounted();
  expect(run.onInput.mock.calls).toEqual([
    ['white', { kind: 'direction', direction: 0 }],
  ]);
  expect(run.onRelease).toHaveBeenCalledTimes(1);
  run.onInput.mockClear();
  run.onRelease.mockClear();
  const before = screen.getByTestId('pong-status').textContent;
  const { button, court } = await open();
  const reset = screen.getByRole('button', { name: 'Try again' });
  expect(reset).toBeDisabled();
  expect(feedback()).toHaveTextContent('Move the left paddle');
  expect(screen.queryByTestId('pong-retry-black-control')).toBeNull();
  const ball = () => screen.getByTestId('pong-retry-ball').getAttribute('cx');
  const original = ball();
  expect(document.activeElement).toBe(court);
  fireEvent.keyDown(court, { key: 'ArrowDown' });
  run.clock.advance(5);
  expect(reset).toBeEnabled();
  expect(ball()).not.toBe(original);
  run.clock.advance();
  fireEvent.keyUp(court, { key: 'ArrowDown' });
  expect(feedback()).toHaveTextContent('Missed');
  expect(run.clock.pending()).toBe(0);
  reset.focus();
  again();
  flush();
  expect(document.activeElement).toBe(court);
  expect(reset).toBeDisabled();
  expect(ball()).toBe(original);
  fireEvent.keyDown(court, { key: 'ArrowUp' });
  run.clock.advance();
  fireEvent.keyUp(court, { key: 'ArrowUp' });
  expect(feedback()).toHaveTextContent('Returned!');
  expect(run.clock.pending()).toBe(0);
  close();
  flush();
  expect(screen.queryByTestId('pong-retry')).toBeNull();
  expect(screen.getByTestId('pong-status').textContent).toBe(before);
  expect(document.activeElement).toBe(button);
  expect(run.onInput).not.toHaveBeenCalled();
  expect(run.onRelease).not.toHaveBeenCalled();
  expect(run.onAction).not.toHaveBeenCalled();
});

test('a touch drag steers only the right paddle in private survival practice', async () => {
  const run = mounted({
    side: 'black',
    choices: ['scoring=survival'],
    paint: true,
  });
  const status = screen.getByTestId('pong-status').textContent;
  const { court } = await open();
  expect(feedback()).toHaveTextContent('Move the right paddle');
  expect(screen.queryByTestId('pong-retry-white-control')).toBeNull();
  expect(court).toHaveAttribute('data-swipe-ignore');
  court.setPointerCapture = () => undefined;
  court.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
  const touch = {
    pointerType: 'touch',
    pointerId: 1,
    clientX: 150,
    clientY: 100,
  };
  fireEvent.pointerDown(court, touch);
  fireEvent.pointerMove(court, { ...touch, clientY: 192 });
  run.clock.advance(48);
  fireEvent.pointerUp(court, { ...touch, clientY: 192 });
  run.clock.advance();
  expect(feedback()).toHaveTextContent('Missed');
  expect(court).not.toHaveAttribute('data-swipe-ignore');
  again();
  flush();
  fireEvent.pointerDown(court, touch);
  fireEvent.pointerMove(court, { ...touch, clientY: 8 });
  run.clock.advance(48);
  fireEvent.pointerUp(court, { ...touch, clientY: 8 });
  run.clock.advance();
  expect(feedback()).toHaveTextContent('Returned!');
  close();
  flush();
  expect(screen.getByTestId('pong-status').textContent).toBe(status);
  expect(run.onInput).not.toHaveBeenCalled();
  expect(run.onAction).not.toHaveBeenCalled();
});

test('leaving, replay, a different result or owner revocation cannot keep a practice surface running', async () => {
  const run = mounted({ paint: true });
  const { court } = await open();
  fireEvent.keyDown(court, { key: 'ArrowUp' });
  run.clock.advance(3);
  expect(run.clock.pending()).toBe(1);
  close();
  flush();
  expect(run.clock.pending()).toBe(0);
  run.setFinal(undefined);
  flush();
  expect(screen.queryByTestId('pong-retry-open')).toBeNull();
  run.setFinal(run.finalPosition + ' ');
  flush();
  expect(screen.queryByTestId('pong-retry-open')).toBeNull();
  run.setFinal(run.finalPosition);
  flush();
  run.setReplay(true);
  flush();
  expect(screen.queryByTestId('pong-retry-open')).toBeNull();
  run.setReplay(false);
  flush();
  const second = await open();
  fireEvent.keyDown(second.court, { key: 'ArrowUp' });
  run.clock.advance(1);
  run.feed.send(null);
  flush();
  expect(run.clock.pending()).toBe(0);
  expect(screen.queryByTestId('pong-retry')).toBeNull();
  expect(screen.queryByTestId('pong-retry-open')).toBeNull();
  expect(screen.getByTestId('result-practice')).toBeVisible();
  run.view.unmount();
  expect(run.feed.observing()).toBeFalse();
});

test('the completed CPU table keeps its dismissed result and restores the same retry launcher', async () => {
  const time = practiceClock();
  const presentation = {
    ...pongGameClient.presentation,
    frame: {
      ...pongGameClient.presentation.frame,
      createBoard: pongBoardOf(PongBoardView),
    },
  };
  renderOnDevice(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 320, height: 568 }}>
        <Loading fallback={null}>
          <PongRetryTable game={presentation} />
        </Loading>
      </TaskContext>
    </ClockProvider>
  ));
  (await screen.findByTestId('game-show-result')).click();
  (await screen.findByTestId('game-result-close')).click();
  const launch = await screen.findByTestId('pong-retry-open');
  const { court } = await open();
  fireEvent.keyDown(court, { key: 'ArrowUp' });
  time.advance();
  expect(feedback()).toHaveTextContent('Returned!');
  close();
  flush();
  expect(screen.queryByTestId('game-result-close')).toBeNull();
  expect(screen.getByTestId('game-session-board-status')).toHaveTextContent(
    'Final score 0–1'
  );
  expect(document.activeElement).toBe(launch);
});
