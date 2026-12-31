import { afterEach, describe, expect, test } from 'bun:test';
import { ClockProvider, useTimers } from '@platform/clock-client/solid';
import {
  createAnsweredMemo,
  createSteadyEffect,
  createSteadyProps,
  createSteadyRenderEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import {
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  flush,
  Loading,
  onCleanup,
} from 'solid-js';

afterEach(cleanup);

const DELAY_MS = 1_000;
const TOUCHED_EVERY_MS = 250;

function alarmFor<T>(read: (touched: number) => T) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const [touched, touch] = createSignal(0);
  const seen: [value: T, previous: T | undefined][] = [];
  let rang = 0;
  function Alarm() {
    const { setTimeout, clearTimeout } = useTimers();
    createSteadyEffect(
      () => read(touched()),
      (value, previous) => {
        seen.push([value, previous]);
        const timer = setTimeout(() => {
          rang += 1;
        }, DELAY_MS);
        return () => clearTimeout(timer);
      }
    );
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Alarm />
    </ClockProvider>
  ));
  return {
    seen,
    rang: () => rang,
    touchFor: (ms: number) => {
      for (let touches = 0; touches < ms / TOUCHED_EVERY_MS; touches += 1) {
        clock.advance(TOUCHED_EVERY_MS);
        touch((n) => n + 1);
        flush();
      }
    },
  };
}

describe('createSteadyEffect', () => {
  test('lets its timer go off although what it reads is touched all the time', () => {
    const alarm = alarmFor(() => 'waiting');
    alarm.touchFor(DELAY_MS);
    expect(alarm.rang()).toBe(1);
    expect(alarm.seen).toEqual([['waiting', undefined]]);
  });

  test('takes a new record with the same parts for the same value', () => {
    const alarm = alarmFor(() => ({ room: 'a', seats: ['x', 'y'] }));
    alarm.touchFor(DELAY_MS);
    expect(alarm.rang()).toBe(1);
  });

  test('starts over when the value changes, and knows the one before', () => {
    const alarm = alarmFor((touched) => touched >= 2);
    alarm.touchFor(DELAY_MS);
    expect(alarm.rang()).toBe(0);
    expect(alarm.seen).toEqual([
      [false, undefined],
      [true, false],
    ]);
  });
});

// regression: an-effect-started-over-after-a-detour
test('an effect that waited behind a placeholder does not start over when its value is back', async () => {
  const [place, go] = createSignal('Games');
  const [part, need] = createSignal<string | Promise<string>>('here');
  const log: string[] = [];
  function BackButton() {
    createSteadyEffect(place, (now, before) => {
      log.push(`${before ?? 'nowhere'} to ${now}`);
      return () => log.push(`left ${now}`);
    });
    return null;
  }
  function Part() {
    const arrived = createMemo(() => part());
    return <>{arrived()}</>;
  }
  const view = render(() => (
    <Loading on={part()} fallback="on its way">
      <BackButton />
      <Part />
    </Loading>
  ));
  const download = Promise.withResolvers<string>();
  need(download.promise);
  flush();
  expect(view.container.textContent).toBe('on its way');
  go('Quoridor');
  flush();
  go('Games');
  flush();
  download.resolve('arrived');
  await waitFor(() => expect(view.container.textContent).toBe('arrived'));
  expect(log).toEqual(['nowhere to Games']);
  go('Chess');
  flush();
  expect(log).toEqual(['nowhere to Games', 'left Games', 'Games to Chess']);
});

describe.each([
  ['createSteadyEffect', createSteadyEffect],
  ['createSteadyRenderEffect', createSteadyRenderEffect],
] as const)('%s', (_name, createSteady) => {
  test('cleans up once, before the component around it does', () => {
    const [name, call] = createSignal('menu');
    const log: string[] = [];
    function Surface() {
      onCleanup(() => log.push('surface gone'));
      createSteady(name, (now) => () => log.push(`${now} gone`));
      return null;
    }
    const { unmount } = render(() => <Surface />);
    call('dialog');
    flush();
    expect(log).toEqual(['menu gone']);
    unmount();
    expect(log).toEqual(['menu gone', 'dialog gone', 'surface gone']);
  });

  test('keeps its registration although what it reads is touched', () => {
    const [touched, touch] = createSignal(0);
    const [shown, show] = createSignal(true);
    const log: string[] = [];
    function Surface() {
      createSteady(
        () => (touched() >= 0 && shown() ? { id: 'menu' } : undefined),
        (surface) => {
          if (surface === undefined) return undefined;
          log.push(`register ${surface.id}`);
          return () => log.push(`unregister ${surface.id}`);
        }
      );
      return null;
    }
    render(() => <Surface />);
    touch(1);
    flush();
    expect(log).toEqual(['register menu']);
    show(false);
    flush();
    expect(log).toEqual(['register menu', 'unregister menu']);
  });

  test('can wait for the first change', () => {
    const [place, go] = createSignal('home');
    const visited: string[] = [];
    function Places() {
      createSteady(
        place,
        (next) => {
          visited.push(next);
        },
        { defer: true }
      );
      return null;
    }
    render(() => <Places />);
    expect(visited).toEqual([]);
    go('games');
    flush();
    expect(visited).toEqual(['games']);
  });
});

function inRoot<T>(work: () => T): T {
  return createRoot((dispose) => {
    const made = work();
    queueMicrotask(dispose);
    return made;
  });
}

function toolForPosition(first: string) {
  const [row, setRow] = createSignal({ position: first, revision: 0 });
  const [tool, setTool] = createSteadySignal(
    () => row().position,
    (position, before: string | undefined) =>
      `${before ?? 'none'}, then start of ${position}`
  );
  return { setRow, tool, setTool };
}

function toolInLanguage() {
  const [language, setLanguage] = createSignal('en');
  const [tool, setTool] = createSteadySignal(
    () => 'a',
    () => `start in ${language()}`
  );
  return { tool, setTool, setLanguage };
}

describe('createSteadySignal', () => {
  test('keeps what was set while its subject says the same', () => {
    const { setRow, tool, setTool } = inRoot(() => toolForPosition('a'));
    setTool('wall');
    flush();
    setRow({ position: 'a', revision: 1 });
    flush();
    expect(tool()).toBe('wall');
  });

  test('starts over when its subject says something else, and knows what was set', () => {
    const { setRow, tool, setTool } = inRoot(() => toolForPosition('a'));
    expect(tool()).toBe('none, then start of a');
    setTool('wall');
    flush();
    setRow({ position: 'b', revision: 1 });
    flush();
    expect(tool()).toBe('wall, then start of b');
  });

  test('starts over for its subject only, whatever else the start reads', () => {
    const { tool, setTool, setLanguage } = inRoot(toolInLanguage);
    setTool('wall');
    flush();
    setLanguage('de');
    flush();
    expect(tool()).toBe('wall');
  });
});

function boardOfRow() {
  const [row, setRow] = createSignal({ position: 'a', moves: ['x'] });
  const workedOut: string[] = [];
  const steady = createSteadyProps({
    get position() {
      return row().position;
    },
    get moves() {
      workedOut.push('moves');
      return [...row().moves];
    },
    size: 3,
    onAction: () => row().position,
  });
  return { setRow, steady, workedOut };
}

function hearing(steady: ReturnType<typeof boardOfRow>['steady']): string[] {
  const heard: string[] = [];
  createEffect(
    () => steady.position,
    (position) => {
      heard.push(position);
    }
  );
  createEffect(
    () => steady.moves,
    (moves) => {
      heard.push(moves.join());
    }
  );
  return heard;
}

describe('createSteadyProps', () => {
  test('wakes a reader only for the property that says something else', () => {
    const { setRow, heard } = inRoot(() => {
      const board = boardOfRow();
      return { ...board, heard: hearing(board.steady) };
    });
    flush();
    setRow({ position: 'a', moves: ['x'] });
    flush();
    setRow({ position: 'a', moves: ['x', 'y'] });
    flush();
    setRow({ position: 'b', moves: ['x', 'y'] });
    flush();
    expect(heard).toEqual(['a', 'x', 'x,y', 'b']);
  });

  test('tells the current value to somebody who only asks once', () => {
    const { setRow, steady } = inRoot(boardOfRow);
    expect(steady.moves).toEqual(['x']);
    setRow({ position: 'b', moves: ['x', 'y'] });
    flush();
    expect(steady.moves).toEqual(['x', 'y']);
    expect(steady.onAction()).toBe('b');
  });

  test('works nothing out before somebody asks', () => {
    const { setRow, workedOut } = inRoot(boardOfRow);
    setRow({ position: 'b', moves: ['x', 'y'] });
    flush();
    expect(workedOut).toEqual([]);
  });

  test('has every property, those that never change too', () => {
    const { steady } = inRoot(boardOfRow);
    expect(steady.size).toBe(3);
    expect(Object.keys(steady)).toEqual([
      'position',
      'moves',
      'size',
      'onAction',
    ]);
  });
});

test('an answered memo reads its source once for every change', () => {
  const [name, rename] = createSignal('Ada');
  let reads = 0;
  const [person, dispose] = createRoot((end) => {
    const answered = createAnsweredMemo(() => {
      reads += 1;
      return { name: name() };
    });
    return [answered, end] as const;
  });
  expect([person(), person()]).toEqual([{ name: 'Ada' }, { name: 'Ada' }]);
  expect(reads).toBe(1);
  rename('Bea');
  flush();
  expect([person(), person()]).toEqual([{ name: 'Bea' }, { name: 'Bea' }]);
  expect(reads).toBe(2);
  dispose();
});
