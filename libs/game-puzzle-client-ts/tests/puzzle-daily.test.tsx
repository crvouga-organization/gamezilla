import { afterEach, expect, test } from 'bun:test';
import {
  dailyResult,
  selectDaily,
  useDailyChoice,
} from '@libs/game-puzzle-client-ts/puzzle-daily';
import { DailyAction } from '@libs/game-puzzle-client-ts/puzzle-daily-view';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { createEffect, createSignal, flush, Show, untrack } from 'solid-js';
import { dailyVisibility } from './daily-visibility';
import { mountSetup } from './puzzle-play-view-fixture';

afterEach(cleanup);

const a = { id: 'a', rating: 1300 };
const b = { id: 'b', rating: 1310 };
const c = { id: 'c', rating: 1320 };

test('the daily prefers fresh puzzles and cycles the least recent when the pool is exhausted', () => {
  const recent = [
    { owner: 'one', day: 3, id: 'a' },
    { owner: 'one', day: 4, id: 'b' },
  ];
  expect(selectDaily(5, recent, [], [])).toBeNull();
  expect(selectDaily(5, recent, [c], [a, b])).toBe('c');
  expect(selectDaily(5, recent, [b], [a, b, c])).toBe('c');
  expect(selectDaily(5, recent, [b], [a, b])).toBe('a');
  expect(selectDaily(5, recent, [], [b])).toBe('b');
});

test('an account keeps its pick across feed changes and remounts until UTC midnight', async () => {
  const storage = new KvImplInMemory();
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse('2026-02-01T23:59:59Z'),
  });
  const [owner, setOwner] = createSignal('alice');
  function mount() {
    let daily: ReturnType<typeof useDailyChoice> | undefined;
    function Probe() {
      daily = useDailyChoice(owner, '');
      return null;
    }
    render(() => (
      <ClockProvider clock={clock} timers={timers}>
        <KvProvider value={storage}>
          <Probe />
        </KvProvider>
      </ClockProvider>
    ));
    if (!daily) throw new Error('missing daily');
    return daily;
  }
  const first = mount();
  await waitFor(() => expect(first.ready()).toBe(true));
  first.choose([a], [a, b]);
  flush();
  first.choose([b], [b]);
  expect(first.current()?.id).toBe('a');
  setOwner('bob');
  flush();
  expect(first.current()).toBeUndefined();
  first.choose([b], [b]);
  flush();
  expect(first.current()?.id).toBe('b');
  cleanup();
  setOwner('alice');
  const second = mount();
  await waitFor(() => expect(second.current()?.id).toBe('a'));
  clock.advance(1000);
  flush();
  expect(second.current()).toBeUndefined();
  second.choose([a], [a, b]);
  flush();
  expect(second.current()?.id).toBe('b');
  cleanup();
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('only a solve of this puzzle today completes the daily and later replays preserve it', () => {
  const choice = { day: 1, owner: 'alice', id: 'a' };
  const solved = {
    puzzleId: 'a',
    kind: 'solved' as const,
    at: '1970-01-02T00:00:00Z',
  };
  const failed = { ...solved, kind: 'failed' as const };
  expect(
    dailyResult(choice, [
      { ...solved, puzzleId: 'b' },
      { ...solved, at: '1970-01-01T23:59:59Z' },
    ])
  ).toBe('new');
  expect(dailyResult(choice, [failed])).toBe('missed');
  expect(dailyResult(choice, [failed, solved, failed])).toBe('solved');
});

test('setup protects pending play and routes resume and replay to the same daily', () => {
  const starts: string[] = [];
  const [pending, setPending] = createSignal<string | null>('b');
  const [result, setResult] = createSignal<'solved' | 'missed'>('missed');
  mountSetup({
    get daily() {
      return (
        <DailyAction
          id="a"
          pendingPuzzle={pending()}
          result={result()}
          available
          onStart={(id) => starts.push(id)}
        />
      );
    },
  });
  const button = () => screen.getByTestId('chess-puzzle-daily');
  expect(button().hasAttribute('disabled')).toBe(true);
  setPending('a');
  flush();
  expect(button().textContent).toContain('Resume daily puzzle');
  fireEvent.click(button());
  setPending(null);
  flush();
  expect(button().textContent).toContain('Retry daily puzzle');
  setResult('solved');
  flush();
  expect(button().textContent).toContain('Replay daily puzzle');
  fireEvent.click(button());
  expect(starts).toEqual(['a', 'a']);
});

test('a watcher cannot start the daily and a missing board cannot spend a start', () => {
  const [stage, setStage] = createSignal<'waiting' | 'ready'>('waiting');
  mountSetup({
    get stage() {
      return stage();
    },
    get daily() {
      return (
        <DailyAction
          id="a"
          pendingPuzzle={null}
          result="new"
          available={false}
          onStart={() => {
            throw new Error('missing board');
          }}
        />
      );
    },
  });
  expect(screen.queryByTestId('chess-puzzle-daily')).toBeNull();
  setStage('ready');
  flush();
  expect(
    screen.getByTestId('chess-puzzle-daily').hasAttribute('disabled')
  ).toBe(true);
});

test('returning to a completed daily offers replay until the new UTC day', async () => {
  const storage = new KvImplInMemory();
  const at = '2026-03-31T23:59:59Z';
  const { clock, timers } = createHarnessClock({ startMs: Date.parse(at) });
  const starts: string[] = [];
  const [solves, setSolves] = createSignal<Parameters<typeof dailyResult>[1]>(
    []
  );
  function ReturningPlayer() {
    const daily = useDailyChoice(() => 'alice', '');
    createEffect(
      () => daily.ready() && !daily.current(),
      (missing) => {
        if (missing)
          untrack(() => daily.choose(solves().length ? [b] : [a], [a, b]));
      }
    );
    return (
      <Show when={daily.current()} keyed>
        {(pick) => (
          <DailyAction
            id={pick.id}
            pendingPuzzle={null}
            result={dailyResult(pick, solves())}
            available
            onStart={(id) => starts.push(id)}
          />
        )}
      </Show>
    );
  }
  const visit = () =>
    mountSetup({
      get daily() {
        return (
          <ClockProvider clock={clock} timers={timers}>
            <KvProvider value={storage}>
              <ReturningPlayer />
            </KvProvider>
          </ClockProvider>
        );
      },
    });
  const button = () => screen.getByTestId('chess-puzzle-daily');
  visit();
  await screen.findByText('Play daily puzzle');
  fireEvent.click(button());
  cleanup();
  setSolves([{ kind: 'solved', puzzleId: 'a', at }]);
  visit();
  await screen.findByText('Replay daily puzzle');
  fireEvent.click(button());
  clock.advance(1000);
  flush();
  expect(button().textContent).toContain('Play daily puzzle');
  fireEvent.click(button());
  expect(starts).toEqual(['a', 'a', 'b']);
});

test('a suspended daily skips missed dates and restores today’s pick after restart', async () => {
  const visibility = dailyVisibility();
  const storage = new KvImplInMemory();
  const nextDay = Date.UTC(2026, 0, 1);
  const { clock, timers } = createHarnessClock({ startMs: nextDay - 1 });
  const picks: string[] = [];
  let candidate = a;
  function Probe() {
    const daily = useDailyChoice(() => 'alice', '');
    createEffect(
      () => daily.ready() && !daily.current(),
      (missing) => {
        if (!missing) return;
        picks.push(candidate.id);
        untrack(() => daily.choose([candidate], [a, b, c]));
      }
    );
    return <Observation testId="daily-id">{daily.current()?.id}</Observation>;
  }
  const visit = () =>
    render(() => (
      <ClockProvider clock={clock} timers={timers} visibility={visibility}>
        <KvProvider value={storage}>
          <Probe />
        </KvProvider>
      </ClockProvider>
    ));
  visit();
  await screen.findByText('a');
  visibility.set(false);
  candidate = b;
  clock.reset(nextDay);
  visibility.set(true);
  expect(screen.getByTestId('daily-id').textContent).toBe('b');
  expect(clock.pendingOneShotCount()).toBe(1);
  expect(clock.nextDueAt()).toBe(nextDay + 86_400_000);
  cleanup();
  expect(visibility.subscribers()).toBe(0);
  expect(clock.nextDueAt()).toBeNull();
  candidate = c;
  visit();
  await screen.findByText('b');
  visibility.set(false);
  expect(clock.nextDueAt()).toBeNull();
  clock.advance(2 * 86_400_000);
  flush();
  expect(picks).toEqual(['a', 'b']);
  cleanup();
  visibility.set(true);
  visit();
  await screen.findByText('c');
  expect(picks).toEqual(['a', 'b', 'c']);
});

test('daily puzzle renders after practice choices and feed settings so late hydration cannot push them down', () => {
  const [available, setAvailable] = createSignal(false);
  mountSetup({
    onSprint: () => undefined,
    get daily() {
      return (
        <DailyAction
          id="a"
          pendingPuzzle={null}
          result="new"
          available={available()}
          onStart={() => undefined}
        />
      );
    },
  });
  const sprint = screen.getByText('Puzzle sprint');
  const themes = screen.getByTestId('puzzle-theme-settings');
  const daily = screen.getByTestId('chess-puzzle-daily');
  expect(
    Boolean(
      sprint.compareDocumentPosition(daily) & Node.DOCUMENT_POSITION_FOLLOWING
    )
  ).toBe(true);
  expect(
    Boolean(
      themes.compareDocumentPosition(daily) & Node.DOCUMENT_POSITION_FOLLOWING
    )
  ).toBe(true);
  setAvailable(true);
  flush();
  expect(
    Boolean(
      themes.compareDocumentPosition(screen.getByTestId('chess-puzzle-daily')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    )
  ).toBe(true);
});

test('daily puzzle guidance replaces its inner text element when availability changes so centered copy never shifts in place', () => {
  const [available, setAvailable] = createSignal(false);
  const [pending, setPending] = createSignal<string | null>(null);
  mountSetup({
    get daily() {
      return (
        <DailyAction
          id="a"
          pendingPuzzle={pending()}
          result="new"
          available={available()}
          onStart={() => undefined}
        />
      );
    },
  });
  const waiting = screen.getByText('Waiting for the daily puzzle to sync.');
  setAvailable(true);
  flush();
  const ready = screen.getByText(
    'Picked for you on this device. Changes at midnight UTC.'
  );
  expect(waiting.isConnected).toBe(false);
  expect(ready).not.toBe(waiting);
  setPending('other');
  flush();
  const blocked = screen.getByText('Finish your current puzzle first.');
  expect(ready.isConnected).toBe(false);
  expect(blocked).not.toBe(ready);
});
