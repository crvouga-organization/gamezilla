import { afterEach, expect, test } from 'bun:test';
import { usePracticeQueue } from '@libs/game-puzzle-client-ts/puzzle-practice-schedule';
import { usePracticeProgress } from '@libs/game-puzzle-client-ts/use-practice-progress';
import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function practiceFixture() {
  const storage = new KvImplInMemory();
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse('2026-01-02'),
  });
  const [owner, setOwner] = createSignal('alice');
  const miss = {
    puzzleId: 'a',
    at: '2026-01-01',
    outcome: 'failed' as const,
    puzzleRating: 0,
    ratingBefore: 0,
    ratingAfter: 0,
    delta: 0,
    rated: false,
  };
  function mount(game: string) {
    let progress: ReturnType<typeof usePracticeProgress> | undefined;
    function Probe() {
      progress = usePracticeProgress(owner, game);
      return null;
    }
    render(() => (
      <ClockProvider clock={clock} timers={timers}>
        <KvProvider value={storage}>
          <Probe />
        </KvProvider>
      </ClockProvider>
    ));
    if (!progress) throw new Error('missing progress');
    return progress;
  }
  return { mount, storage, clock, setOwner, miss };
}

test('practice follows the owner and game across remounts, and ignores stale drills', async () => {
  const { mount, storage, clock, setOwner, miss } = practiceFixture();
  const first = mount('primary');
  const stale = first.forAttempt({ ...miss, puzzleId: 'b' });
  first.forAttempt(miss)();
  await waitFor(() => expect(first.practiced().get('a')).toBe(miss.at));
  await waitFor(() => expect(first.canSave()).toBe(true));
  storage.armFault(new Error('Disk full'));
  await first.toggleSaved(miss);
  flush();
  expect(first.saveFailed()).toBe(true);
  expect(first.saved().size).toBe(0);
  await first.toggleSaved(miss);
  flush();
  expect(first.saved().has('a')).toBe(true);
  setOwner('bob');
  flush();
  stale();
  expect(first.saved().size).toBe(0);
  first.forAttempt({ ...miss, puzzleId: 'c' })();
  await waitFor(() => expect([...first.practiced()]).toEqual([['c', miss.at]]));
  cleanup();
  setOwner('alice');
  flush();
  const other = mount('other');
  await waitFor(() => expect(other.canSave()).toBe(true));
  expect(other.saved().size).toBe(0);
  other.forAttempt({ ...miss, puzzleId: 'd' })();
  await waitFor(() => expect([...other.practiced()]).toEqual([['d', miss.at]]));
  cleanup();
  const restored = mount('primary');
  await waitFor(() => expect(restored.saved().has('a')).toBe(true));
  expect(restored.retries().get('a')?.due).toBe(clock.now() + 86400000);
  const archived = restored.saved().get('a');
  if (!archived) throw new Error('Missing archived bookmark');
  expect(archived).toEqual(miss);
  storage.armFault(new Error('Removal failed'));
  await restored.toggleSaved(archived);
  flush();
  expect(restored.saveFailed()).toBe(true);
  expect(restored.saved().get('a')).toEqual(miss);
  await restored.toggleSaved(archived);
  flush();
  expect(restored.saved().size).toBe(0);
  await waitFor(() =>
    expect([...restored.practiced()]).toEqual([['a', miss.at]])
  );
});

function scheduleFixture() {
  const storage = new KvImplInMemory();
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse('2026-01-02'),
  });
  const miss = {
    puzzleId: 'a',
    at: '2026-01-01',
    outcome: 'failed' as const,
    puzzleRating: 0,
    ratingBefore: 0,
    ratingAfter: 0,
    delta: 0,
    rated: false,
  };
  const [log, setLog] = createSignal<readonly PuzzleGameLogEntry[]>([miss]);
  let model:
    | {
        progress: ReturnType<typeof usePracticeProgress>;
        queue: ReturnType<typeof usePracticeQueue>;
      }
    | undefined;
  function Probe() {
    const progress = usePracticeProgress(() => 'alice', 'primary');
    const queue = usePracticeQueue(log, progress.retries);
    model = { progress, queue };
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={storage}>
        <Probe />
      </KvProvider>
    </ClockProvider>
  ));
  if (!model) throw new Error('Missing fixture');
  return { ...model, miss, storage, clock, setLog };
}

test('clean solves advance at the 1, 3 and 7 day boundaries, then retire', async () => {
  const { clock, storage, progress, queue, miss, setLog } = scheduleFixture();
  await waitFor(() => expect(progress.canSave()).toBe(true));
  const solve = progress.forAttempt(miss);
  storage.armFault(new Error('Disk full'));
  solve();
  await waitFor(() => expect(progress.practiceFailed()).toBe(true));
  expect(queue().next).toBeNull();
  progress.retryPractice();
  const day = 86400000;
  for (const interval of [1, 3, 7]) {
    const due = clock.now() + day * interval;
    await waitFor(() => expect(queue().next).toBe(due));
    clock.advance(day * interval - 1);
    flush();
    expect(queue().due).toEqual([]);
    solve();
    await storage.tx(() => Promise.resolve(undefined));
    flush();
    expect(queue().next).toBe(due);
    clock.advance(1);
    flush();
    expect(queue().due).toEqual([miss]);
    solve();
  }
  await waitFor(() => expect(queue()).toEqual({ due: [], next: null }));
  expect(progress.practiced().get('a')).toBe(miss.at);
  expect(clock.pendingOneShotCount()).toBe(0);
  const newer = { ...miss, at: '2026-01-14' };
  setLog([newer]);
  flush();
  progress.forAttempt(newer)();
  await waitFor(() => expect(queue().next).toBe(clock.now() + day));
  setLog([{ ...miss, at: '2026-01-15', outcome: 'solved' }]);
  flush();
  expect(queue().next).toBeNull();
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('a distant review wakes weekly without moving its due date', async () => {
  const { clock, progress, queue, miss, setLog } = scheduleFixture();
  const day = 86_400_000;
  const due = clock.now() + day;
  await waitFor(() => expect(progress.canSave()).toBe(true));
  progress.forAttempt(miss)();
  await waitFor(() => expect(queue().next).toBe(due));
  clock.reset(due - 8 * day);
  setLog([miss]);
  flush();
  expect(clock.nextDueAt()).toBe(due - day);
  clock.advance(7 * day);
  flush();
  expect(queue()).toEqual({ due: [], next: due });
  expect(clock.nextDueAt()).toBe(due);
  clock.advance(day);
  flush();
  expect(queue()).toEqual({ due: [miss], next: null });
  expect(clock.pendingOneShotCount()).toBe(0);
});
