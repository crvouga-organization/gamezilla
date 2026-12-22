import { afterEach, expect, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { useDrawingTurn } from '../src/screen-slot';

afterEach(cleanup);

function createControlledFramePort() {
  let nextId = 1;
  const callbacks = new Map<number, (time: number) => void>();
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
  };
  const flushFrame = (time = 16) => {
    const batch = [...callbacks.entries()];
    callbacks.clear();
    for (const [, callback] of batch) callback(time);
  };
  return {
    frame,
    flushFrame,
    pendingFrames: () => callbacks.size,
  };
}

function DrawingSlot(props: { readonly id: string }) {
  const ready = useDrawingTurn();
  return <span data-testid={props.id}>{ready() ? 'ready' : 'waiting'}</span>;
}

test('useDrawingTurn releases at most one queued drawing per paint even when timers advance past 40ms', async () => {
  const time = createHarnessClock();
  const { frame, flushFrame, pendingFrames } = createControlledFramePort();

  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={frame}>
      <DrawingSlot id="slot-1" />
      <DrawingSlot id="slot-2" />
      <DrawingSlot id="slot-3" />
    </ClockProvider>
  ));

  const states = () => [
    view.getByTestId('slot-1').textContent,
    view.getByTestId('slot-2').textContent,
    view.getByTestId('slot-3').textContent,
  ];

  expect(states()).toEqual(['waiting', 'waiting', 'waiting']);
  expect(pendingFrames()).toBe(1);

  flushFrame(16);
  time.clock.advance(200);
  await Promise.resolve();
  flush();
  expect(states()).toEqual(['ready', 'waiting', 'waiting']);
  expect(pendingFrames()).toBe(1);

  flushFrame(32);
  time.clock.advance(200);
  await Promise.resolve();
  flush();
  expect(states()).toEqual(['ready', 'ready', 'waiting']);
  expect(pendingFrames()).toBe(1);

  flushFrame(48);
  time.clock.advance(0);
  await Promise.resolve();
  flush();
  expect(states()).toEqual(['ready', 'ready', 'ready']);
  expect(pendingFrames()).toBe(0);
});

test('useDrawingTurn skips unmounted queued drawings and cancels frames when empty', async () => {
  const time = createHarnessClock();
  const { frame, flushFrame, pendingFrames } = createControlledFramePort();
  const [showAll, setShowAll] = createSignal(true);
  const [showSecond, setShowSecond] = createSignal(true);

  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={frame}>
      <Show when={showAll()}>
        <DrawingSlot id="slot-a" />
        <Show when={showSecond()}>
          <DrawingSlot id="slot-b" />
        </Show>
        <DrawingSlot id="slot-c" />
      </Show>
    </ClockProvider>
  ));

  setShowSecond(false);
  flush();
  flushFrame(16);
  time.clock.advance(0);
  await Promise.resolve();
  flush();
  expect(view.getByTestId('slot-a').textContent).toBe('ready');
  expect(view.getByTestId('slot-c').textContent).toBe('waiting');

  setShowAll(false);
  flush();
  expect(pendingFrames()).toBe(0);
});
