import { afterEach, expect, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { useDrawingTurn, useStageReady } from '../src/screen-slot';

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

function DrawingSlot(props: {
  readonly id: string;
  readonly onReady?: (() => void) | undefined;
}) {
  const turn = useDrawingTurn();
  return (
    <span data-testid={props.id} data-shown={String(turn.show())}>
      <Show when={turn.draw()} fallback="waiting">
        {(() => {
          props.onReady?.();
          return 'ready';
        })()}
      </Show>
    </span>
  );
}

test('useDrawingTurn paces the next drawing 40ms after a slow drawing finishes instead of piling into one frame', () => {
  const time = createHarnessClock();
  const { frame, flushFrame, pendingFrames } = createControlledFramePort();

  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={frame}>
      <DrawingSlot
        id="slot-1"
        onReady={() => {
          time.clock.advance(63);
        }}
      />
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
  time.clock.advance(0);
  flush();
  expect(states()).toEqual(['ready', 'waiting', 'waiting']);

  time.clock.advance(39);
  flush();
  expect(states()).toEqual(['ready', 'waiting', 'waiting']);

  time.clock.advance(1);
  flush();
  expect(states()).toEqual(['ready', 'ready', 'waiting']);

  time.clock.advance(40);
  flush();
  expect(states()).toEqual(['ready', 'ready', 'ready']);
  expect(pendingFrames()).toBe(0);
});

test('drawings asked for together are shown together, once the last is drawn', () => {
  const time = createHarnessClock();
  const { frame, flushFrame } = createControlledFramePort();
  const [third, setThird] = createSignal(true);
  const [late, setLate] = createSignal(false);
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={frame}>
      <DrawingSlot id="slot-1" />
      <DrawingSlot id="slot-2" />
      <Show when={third()}>
        <DrawingSlot id="slot-3" />
      </Show>
      <Show when={late()}>
        <DrawingSlot id="slot-late" />
      </Show>
    </ClockProvider>
  ));
  const shown = (id: string) => view.getByTestId(id).dataset['shown'];
  flushFrame(16);
  time.clock.advance(0);
  flush();
  expect(view.getByTestId('slot-1').textContent).toBe('ready');
  expect(shown('slot-1')).toBe('false');

  setLate(true);
  flush();
  time.clock.advance(16);
  flush();
  expect(view.getByTestId('slot-2').textContent).toBe('ready');
  expect([shown('slot-1'), shown('slot-2')]).toEqual(['false', 'false']);

  // One that leaves unseen does not hold the others back, and neither does
  // one that was asked for after they began.
  setThird(false);
  flush();
  expect([shown('slot-1'), shown('slot-2')]).toEqual(['true', 'true']);
  expect(shown('slot-late')).toBe('false');
  time.clock.advance(16);
  flush();
  expect(shown('slot-late')).toBe('true');
});

test('slow drawings are shown in groups instead of keeping every slot empty', () => {
  const time = createHarnessClock();
  let spentDrawing = 0;
  const clock = { now: () => time.clock.now() + spentDrawing };
  const { frame, flushFrame } = createControlledFramePort();
  const ids = ['one', 'two', 'three', 'four'];
  const view = render(() => (
    <ClockProvider clock={clock} timers={time.timers} frame={frame}>
      {ids.map((id) => (
        <DrawingSlot
          id={id}
          onReady={() => {
            spentDrawing += 300;
          }}
        />
      ))}
    </ClockProvider>
  ));
  const shown = () => ids.map((id) => view.getByTestId(id).dataset['shown']);
  const next = (ms: number) => {
    time.clock.advance(ms);
    flush();
  };
  flushFrame(16);
  next(0);
  expect(shown()).toEqual(['false', 'false', 'false', 'false']);
  next(40);
  expect(shown()).toEqual(['true', 'true', 'false', 'false']);
  next(40);
  expect(shown()).toEqual(['true', 'true', 'false', 'false']);
  next(40);
  expect(shown()).toEqual(['true', 'true', 'true', 'true']);
});

test('useDrawingTurn skips unmounted queued drawings and cancels timers when empty', () => {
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
  flush();
  expect(view.getByTestId('slot-a').textContent).toBe('ready');
  expect(view.getByTestId('slot-c').textContent).toBe('waiting');

  setShowAll(false);
  flush();
  time.clock.advance(200);
  flush();
  expect(pendingFrames()).toBe(0);
});

test('screen artwork waits for its visible turn and completed drawings stay mounted', () => {
  const { clock, timers } = createHarnessClock();
  const { frame, flushFrame, pendingFrames } = createControlledFramePort();
  const [active, show] = createSignal(true);
  function Artwork() {
    const ready = useStageReady('after-controls');
    return <span data-testid="art">{ready() ? 'ready' : 'waiting'}</span>;
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <KeepAlivePane paneId="library" active={active}>
        <Artwork />
        <DrawingSlot id="first" />
        <DrawingSlot id="next" />
      </KeepAlivePane>
    </ClockProvider>
  ));
  const paint = () => {
    flushFrame();
    clock.advance(0);
    flush();
  };
  show(false);
  flush();
  expect(pendingFrames()).toBe(0);
  expect(clock.nextDueAt()).toBeNull();
  show(true);
  flush();
  paint();
  expect(view.getByTestId('art').textContent).toBe('ready');
  expect(view.getByTestId('first').textContent).toBe('ready');
  show(false);
  flush();
  expect(clock.nextDueAt()).toBeNull();
  clock.advance(1000);
  expect(view.getByTestId('first').textContent).toBe('ready');
  expect(view.getByTestId('next').textContent).toBe('waiting');
  show(true);
  flush();
  paint();
  expect(view.getByTestId('next').textContent).toBe('ready');
  expect(clock.nextDueAt()).toBeNull();
});

test('useDrawingTurn invokes beforePostPaint before flushing the painted drawing turn', () => {
  const { clock, timers } = createHarnessClock();
  const { frame: base, flushFrame } = createControlledFramePort();
  const order: string[] = [];
  const frame: FramePort = {
    ...base,
    beforePostPaint: () => order.push('beforePostPaint'),
  };
  render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <DrawingSlot id="slot-1" onReady={() => order.push('draw-1')} />
      <DrawingSlot id="slot-2" onReady={() => order.push('draw-2')} />
    </ClockProvider>
  ));
  flushFrame(16);
  clock.advance(0);
  flush();
  expect(order).toEqual(['beforePostPaint', 'draw-1']);

  clock.advance(40);
  flush();
  expect(order).toEqual(['beforePostPaint', 'draw-1', 'draw-2']);
});
