import { afterEach, expect, test } from 'bun:test';
import {
  type ClockContextValue,
  ClockProvider,
} from '@pkgs/clock-client-ts/solid';
import { useResultReveal } from '@pkgs/game-ui-client-ts/game-activity';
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
  return { value: { clock, timers }, advance };
}

function mountReveal(options: { initialFinished: boolean; skip?: boolean }) {
  const time = createTestTime();
  const [finished, setFinished] = createSignal(options.initialFinished);
  const [skip, setSkip] = createSignal(options.skip === true);
  let revealed: (() => boolean) | undefined;
  render(() => (
    <ClockProvider clock={time.value.clock} timers={time.value.timers}>
      {(() => {
        revealed = useResultReveal(finished, skip);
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
      setSkip(next);
      flush();
    },
    advance: time.advance,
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
