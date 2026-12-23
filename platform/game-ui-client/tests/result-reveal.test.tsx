import { afterEach, expect, test } from 'bun:test';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { useResultReveal } from '@platform/game-ui-client/game-activity';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

type Scheduled = {
  readonly id: number;
  readonly due: number;
  readonly run: () => void;
};

function createTestTime(): {
  readonly value: ClockContextValue;
  readonly advance: (ms: number) => void;
  readonly pending: () => number;
} {
  let now = 0;
  let nextId = 1;
  const tasks = new Map<number, Scheduled>();
  const clock: ClockContextValue['clock'] = {
    now: () => now,
  };
  const timers: ClockContextValue['timers'] = {
    setTimeout: (callback, ms) => {
      const id = nextId++;
      tasks.set(id, { id, due: now + ms, run: callback });
      return id;
    },
    clearTimeout: (handle) => {
      tasks.delete(Number(handle));
    },
    setInterval: () => {
      throw new Error('Unexpected setInterval in result reveal test');
    },
    clearInterval: () => undefined,
  };
  const advance = (ms: number): void => {
    const target = now + ms;
    for (let step = 0; step < 100; step += 1) {
      let next: Scheduled | undefined;
      for (const task of tasks.values()) {
        if (task.due <= target && (!next || task.due < next.due)) next = task;
      }
      if (!next) break;
      tasks.delete(next.id);
      now = next.due;
      next.run();
    }
    now = target;
    flush();
  };
  return { value: { clock, timers }, advance, pending: () => tasks.size };
}

function mountReveal(options: { initialFinished: boolean; skip?: boolean }) {
  const time = createTestTime();
  const [finished, setFinished] = createSignal(options.initialFinished);
  const [sheet, setSheet] = createSignal({ open: options.skip === true });
  let revealed: (() => boolean) | undefined;
  const view = render(() => (
    <ClockProvider clock={time.value.clock} timers={time.value.timers}>
      {(() => {
        revealed = useResultReveal(finished, () => sheet().open);
        return <div />;
      })()}
    </ClockProvider>
  ));
  flush();
  return {
    revealed: () => revealed?.() === true,
    setFinished: (next: boolean) => {
      setFinished(next);
      flush();
    },
    setSkip: (next: boolean) => {
      setSheet({ open: next });
      flush();
    },
    advance: time.advance,
    pending: time.pending,
    unmount: view.unmount,
  };
}

test('a new finish pauses briefly on the final board and reveals the result dialog at 600ms', () => {
  const view = mountReveal({ initialFinished: false });
  expect(view.revealed()).toBe(false);
  view.setFinished(true);
  expect(view.revealed()).toBe(false);
  view.advance(599);
  expect(view.revealed()).toBe(false);
  view.advance(1);
  expect(view.revealed()).toBe(true);
});

test('a restored finish reveals immediately without pausing', () => {
  const view = mountReveal({ initialFinished: true });
  expect(view.revealed()).toBe(true);
});

test('skipping the pause reveals the result immediately', () => {
  const view = mountReveal({ initialFinished: false, skip: true });
  view.setFinished(true);
  expect(view.revealed()).toBe(true);
});

test('opening a sheet during the pause reveals once and cancels the old deadline', () => {
  const view = mountReveal({ initialFinished: false });
  view.setFinished(true);
  view.advance(200);
  expect(view.pending()).toBe(1);
  view.setSkip(true);
  expect(view.revealed()).toBe(true);
  expect(view.pending()).toBe(0);
  view.setSkip(false);
  expect(view.revealed()).toBe(true);
  expect(view.pending()).toBe(0);
  view.setFinished(false);
  view.setFinished(true);
  view.advance(400);
  expect(view.revealed()).toBe(false);
  view.advance(200);
  expect(view.revealed()).toBe(true);
});

test('a refreshed sheet state keeps the original deadline and cannot restart a shown result', () => {
  const view = mountReveal({ initialFinished: false });
  view.setFinished(true);
  view.advance(250);
  view.setSkip(false);
  view.advance(349);
  expect(view.revealed()).toBe(false);
  view.advance(1);
  expect(view.revealed()).toBe(true);
  view.setSkip(true);
  view.setSkip(false);
  expect(view.revealed()).toBe(true);
  expect(view.pending()).toBe(0);
});

test('leaving play during the reveal delay clears its timer', () => {
  const view = mountReveal({ initialFinished: false });
  view.setFinished(true);
  expect(view.pending()).toBe(1);
  view.unmount();
  expect(view.pending()).toBe(0);
});

test('leaving a finished state cancels the pending pause and gives the next finish the full brief pause', () => {
  const view = mountReveal({ initialFinished: false });
  view.setFinished(true);
  view.advance(400);
  expect(view.revealed()).toBe(false);
  view.setFinished(false);
  view.setFinished(true);
  view.advance(300);
  expect(view.revealed()).toBe(false);
  view.advance(300);
  expect(view.revealed()).toBe(true);
});
