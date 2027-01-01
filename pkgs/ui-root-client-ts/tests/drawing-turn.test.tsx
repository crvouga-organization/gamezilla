import { afterEach, expect, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { useDrawingTurn } from '@pkgs/ui-root-client-ts/screen-slot';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function paintedFrames() {
  const waiting = new Map<number, (timestampMs: number) => void>();
  let nextId = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      const id = ++nextId;
      waiting.set(id, callback);
      return id;
    },
    cancel: (id) => {
      waiting.delete(id);
    },
  };
  return {
    port,
    pendingCount: () => waiting.size,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

test('useDrawingTurn mounts strictly one queued item per painted frame even after a slow frame', () => {
  const { clock, timers } = createHarnessClock();
  const frames = paintedFrames();
  const mounted: string[] = [];

  function Card(props: { readonly id: string }) {
    const turn = useDrawingTurn();
    return (
      <Show when={turn()}>
        {(() => {
          mounted.push(props.id);
          return <span data-testid={props.id}>{props.id}</span>;
        })()}
      </Show>
    );
  }

  render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frames.port}>
      <Card id="first" />
      <Card id="second" />
      <Card id="third" />
    </ClockProvider>
  ));
  flush();
  expect(mounted).toEqual([]);

  frames.paint();
  clock.advance(200);
  flush();
  expect(mounted).toEqual(['first']);

  frames.paint();
  clock.advance(200);
  flush();
  expect(mounted).toEqual(['first', 'second']);

  frames.paint();
  clock.advance(0);
  flush();
  expect(mounted).toEqual(['first', 'second', 'third']);
});

test('useDrawingTurn skips cancelled items and cancels pending frames when every caller leaves', () => {
  const { clock, timers } = createHarnessClock();
  const frames = paintedFrames();
  const mounted: string[] = [];
  const [showFirst, setShowFirst] = createSignal(true);
  const [showSecond, setShowSecond] = createSignal(true);

  function Card(props: { readonly id: string }) {
    const turn = useDrawingTurn();
    return (
      <Show when={turn()}>
        {(() => {
          mounted.push(props.id);
          return <span>{props.id}</span>;
        })()}
      </Show>
    );
  }

  render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frames.port}>
      <Show when={showFirst()}>
        <Card id="first" />
      </Show>
      <Show when={showSecond()}>
        <Card id="second" />
      </Show>
    </ClockProvider>
  ));
  flush();
  expect(frames.pendingCount()).toBe(1);

  setShowFirst(false);
  flush();
  frames.paint();
  clock.advance(0);
  flush();
  expect(mounted).toEqual(['second']);

  setShowSecond(false);
  flush();
  expect(frames.pendingCount()).toBe(0);
});
