import { afterEach, expect, test } from 'bun:test';
import { GameReplayScreenView } from '@libs/game-session-client-ts/game-replay-screen-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ReviewMoves } from '@pkgs/game-ui-client-ts/game-subject';
import { SessionState } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show, untrack } from 'solid-js';
import * as clocks from './replay-clock-fixture';
import { mountScreen } from './replay-review-fixture';

afterEach(cleanup);

function createVisibility() {
  let visible = true;
  const listeners = new Set<() => void>();
  return {
    listeners,
    visibility: {
      isVisible: () => visible,
      subscribe: (notify: () => void) => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
    },
    setVisible: (next: boolean) => {
      visible = next;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function mount(live = false) {
  const time = createHarnessClock();
  const [ply, seek] = createSignal(3);
  const [readOnly, lock] = createSignal(false);
  const { visibility, setVisible, listeners } = createVisibility();
  const mounted = renderWithI18n(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility}
    >
      <TaskContext scope="content">
        <SessionState
          value={{
            content: null,
            get readOnly() {
              return readOnly();
            },
          }}
        >
          <Show
            when={live}
            fallback={
              <ReviewMoves
                source="replay"
                total={3}
                ply={ply()}
                onSeek={seek}
              />
            }
          >
            <ReviewMoves
              source="live"
              following
              returnLive={() => seek(3)}
              total={3}
              ply={ply()}
              onSeek={seek}
            />
          </Show>
        </SessionState>
      </TaskContext>
    </ClockProvider>
  ));
  const tick = (ms = 1200) => {
    time.clock.advance(ms);
    flush();
  };
  const toggle = () => {
    fireEvent.click(screen.getByTestId('game-history-review-play'));
    flush();
  };
  return { ply, seek, lock, tick, toggle, mounted, setVisible, listeners };
}

test('play restarts a completed replay, pauses, resumes and stops at the last move', () => {
  const { ply, tick, toggle } = mount();
  toggle();
  expect(ply()).toBe(0);
  tick();
  expect(ply()).toBe(1);
  toggle();
  tick();
  expect(ply()).toBe(1);
  toggle();
  tick();
  expect(ply()).toBe(2);
  tick();
  tick();
  expect(ply()).toBe(3);
  expect(screen.getByRole('button', { name: 'Play replay' })).toBeDefined();
});

test('keyboard navigation, analysis, read-only transitions and unmount interrupt replay', () => {
  const { ply, seek, tick, toggle, lock, mounted } = mount();
  toggle();
  fireEvent.keyDown(document, { key: 'ArrowRight', altKey: true });
  flush();
  expect(ply()).toBe(0);
  fireEvent.keyDown(document, { key: 'ArrowRight' });
  flush();
  expect(ply()).toBe(1);
  tick();
  expect(ply()).toBe(1);
  toggle();
  seek(2);
  flush();
  tick();
  expect(ply()).toBe(2);
  toggle();
  lock(true);
  flush();
  lock(false);
  flush();
  tick();
  expect(ply()).toBe(2);
  toggle();
  mounted.unmount();
  tick();
  expect(ply()).toBe(2);
});

test('live record controls never offer automatic playback', () => {
  mount(true);
  expect(screen.queryByTestId('game-history-review-speed')).toBeNull();
  expect(screen.queryByTestId('game-history-review-play')).toBeNull();
});

test('speed cycles through fast, slow and normal without skipping moves', () => {
  const { ply, tick, toggle } = mount();
  const changeSpeed = () => {
    fireEvent.click(screen.getByTestId('game-history-review-speed'));
    flush();
  };
  toggle();
  tick(300);
  changeSpeed();
  tick(599);
  expect(ply()).toBe(0);
  tick(1);
  expect(ply()).toBe(1);
  changeSpeed();
  tick(2399);
  expect(ply()).toBe(1);
  tick(1);
  expect(ply()).toBe(2);
  changeSpeed();
  tick(1199);
  expect(ply()).toBe(2);
  tick(1);
  expect(ply()).toBe(3);
});

test('backgrounding pauses replay until explicitly restarted', () => {
  const { ply, tick, toggle, setVisible, listeners, mounted } = mount();
  toggle();
  tick();
  expect(ply()).toBe(1);
  setVisible(false);
  expect(listeners.size).toBe(0);
  tick();
  setVisible(true);
  tick();
  expect(ply()).toBe(1);
  expect(screen.getByRole('button', { name: 'Play replay' })).toBeDefined();
  toggle();
  tick();
  expect(ply()).toBe(2);
  mounted.unmount();
  expect(listeners.size).toBe(0);
});

test('Home at the starting position pauses playback', () => {
  const { ply, tick, toggle } = mount();
  toggle();
  fireEvent.keyDown(document, { key: 'Home' });
  flush();
  tick();
  expect(ply()).toBe(0);
  expect(screen.getByRole('button', { name: 'Play replay' })).toBeDefined();
});

test.each([2, 3, 4])(
  'only the final position shows the recorded clocks for %i seats',
  (count) => {
    const { click } = mountScreen({ players: clocks.timed.slice(0, count) });
    clocks.expectHidden();
    click('game-history-review-last');
    clocks.expectFinal(count);
    click('game-history-review-back');
    clocks.expectHidden();
    click('game-history-review-forward');
    clocks.expectFinal(count);
    click('game-history-review-play');
    clocks.expectHidden();
  }
);

test('a bot replay with no recorded clocks keeps its compact layout', () => {
  const { click } = mountScreen({ players: clocks.untimed });
  click('game-history-review-last');
  expect(screen.queryByTestId('game-history-review-players')).toBeNull();
});

test('opening the replay menu pauses until the player explicitly resumes', () => {
  const { click, tick, ply } = mountScreen();
  click('game-history-review-play');
  tick();
  expect(ply()).toBe(1);
  click('game-session-commands');
  expect(screen.getByTestId('game-session-resume')).toBeDefined();
  expect(screen.queryByTestId('game-history-bookmark')).toBeNull();
  expect(screen.queryByTestId('game-history-find-position')).toBeNull();
  expect(
    screen.getByTestId('game-history-review-back-to-list').textContent
  ).toContain('All games');
  tick();
  expect(ply()).toBe(1);
  fireEvent.keyDown(document, { key: 'ArrowRight' });
  flush();
  expect(ply()).toBe(1);
  click('game-session-resume');
  tick();
  expect(ply()).toBe(1);
  click('game-history-review-play');
  tick();
  expect(ply()).toBe(2);
});

test('finding the displayed position keeps the replay paused', () => {
  const visited: number[] = [];
  const { click, tick, ply } = mountScreen({
    onExplore: () => visited.push(ply()),
  });
  click('game-history-review-play');
  tick();
  click('game-session-commands');
  tick();
  const id = 'game-history-find-position';
  expect(screen.getByTestId(id).textContent).toContain('Find this position');
  click(id);
  expect(visited).toEqual([1]);
  tick();
  expect(ply()).toBe(1);
});

test.each(['summary', 'report'])(
  'a grade jump from the %s to the displayed move pauses until playback is restarted',
  (source) => {
    const { click, tick, ply } = mountScreen({ withReview: true });
    click('game-history-review-play');
    tick();
    expect(ply()).toBe(1);
    if (source === 'report') click('companion-review-open');
    click('review-grade-white-mistake');
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeDefined();
    tick();
    expect(ply()).toBe(1);
    click('game-history-review-play');
    tick();
    expect(ply()).toBe(2);
  }
);

test('analyzing a line pauses playback and keeps replay keys out of the dialog', () => {
  const { click, tick, ply } = mountScreen({ withReview: true });
  click('game-history-review-play');
  tick();
  expect(ply()).toBe(1);
  click('companion-analysis-open');
  expect(screen.getByText('fixture:1')).toBeDefined();
  expect(screen.getByText('white perspective')).toBeDefined();
  click('companion-analysis-flip');
  expect(screen.getByText('black perspective')).toBeDefined();
  tick();
  expect(ply()).toBe(1);
  fireEvent.keyDown(document, { key: 'ArrowRight' });
  fireEvent.keyDown(document, { key: ' ' });
  flush();
  tick();
  expect(ply()).toBe(1);
  click('companion-analysis-close');
  expect(screen.queryByText('fixture:1')).toBeNull();
  tick();
  expect(ply()).toBe(1);
  click('game-history-review-play');
  tick();
  expect(ply()).toBe(2);
});

test('inspecting a better move stops replay on the suggested position', () => {
  const { click, tick, ply } = mountScreen({ withReview: true });
  click('game-history-review-play');
  tick();
  expect(ply()).toBe(1);
  click('companion-review-best');
  expect(ply()).toBe(0);
  tick();
  expect(ply()).toBe(0);
  expect(screen.getByRole('button', { name: 'Play replay' })).toBeDefined();
  click('companion-review-best');
  tick();
  expect(ply()).toBe(1);
  click('game-history-review-play');
  tick();
  expect(ply()).toBe(2);
});

test('changing the clock moves playback to the new timer and a shorter record cancels it', () => {
  const first = createHarnessClock();
  const next = createHarnessClock();
  const [time, replaceClock] = createSignal(first);
  const [total, resize] = createSignal(4);
  const [ply, seek] = createSignal(0);
  renderWithI18n(() => (
    <ClockProvider clock={time().clock} timers={time().timers}>
      <TaskContext scope="content">
        <ReviewMoves
          source="replay"
          total={total()}
          ply={ply()}
          onSeek={seek}
        />
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByTestId('game-history-review-play'));
  flush();
  replaceClock(next);
  flush();
  first.clock.advance(1200);
  flush();
  expect(untrack(ply)).toBe(0);
  next.clock.advance(1200);
  flush();
  expect(untrack(ply)).toBe(1);
  resize(3);
  flush();
  next.clock.advance(1200);
  flush();
  expect(untrack(ply)).toBe(1);
  expect(screen.getByRole('button', { name: 'Play replay' })).toBeDefined();
});

test('replay age follows timestamp and clock changes and disappears for unknown dates', () => {
  const { replaceClock, end } = mountScreen();
  end(new Date(0).toISOString());
  flush();
  expect(document.body.textContent).toContain('just now');
  replaceClock(createHarnessClock({ startMs: 120000 }));
  flush();
  expect(document.body.textContent).toContain('2m ago');
  end(new Date(60000).toISOString());
  flush();
  expect(document.body.textContent).toContain('1m ago');
  end(null);
  flush();
  expect(document.body.textContent).not.toContain('1m ago');
});

test('a completed simulation shows its final board and result without move controls', () => {
  const time = createHarnessClock();
  let returns = 0;
  const seeks: number[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
        <GameReplayScreenView
          players={[]}
          outcome="won"
          endedAt={null}
          ply={0}
          moves={[]}
          moveHeading=""
          position="fixture:1:final"
          board="Completed board"
          onSeek={(ply) => seeks.push(ply)}
          onStudy={() => undefined}
          notation="final game record"
          copyNotation={() => Promise.resolve(undefined)}
          backLabel="Back to standings"
          onBack={() => {
            returns++;
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const summary = screen.getByTestId('game-history-review-move');
  expect(summary.getAttribute('data-shown-position')).toBe('fixture:1:final');
  expect(summary.textContent).toContain('Final position');
  expect(summary.textContent).toContain('You won');
  expect(screen.getByText('Completed board')).toBeDefined();
  for (const suffix of ['play', 'speed', 'steps', 'moves']) {
    expect(screen.queryByTestId('game-history-review-' + suffix)).toBeNull();
  }
  fireEvent.keyDown(document, { key: 'ArrowRight' });
  flush();
  expect(seeks).toEqual([]);
  fireEvent.click(screen.getByTestId('game-session-commands'));
  flush();
  expect(screen.queryByTestId('game-history-practice')).toBeNull();
  expect(screen.getByTestId('game-history-copy-notation')).toBeDefined();
  const back = screen.getByTestId('game-history-review-back-to-list');
  expect(back.textContent).toContain('Back to standings');
  fireEvent.click(back);
  flush();
  expect(returns).toBe(1);
});

test('saving and removing a replay on this device keeps playback paused', () => {
  const { click, tick, ply, setBookmark } = mountScreen();
  const id = 'game-history-bookmark';
  let active = false;
  const toggle = () => {
    active = !active;
    setBookmark((previous) => previous && { ...previous, active });
  };
  setBookmark({ active, ready: false, failed: false, toggle });
  click('game-history-review-play');
  tick();
  click('game-session-commands');
  expect(screen.getByTestId(id).textContent).toBe('Save game');
  click(id);
  expect(active).toBe(false);
  setBookmark({ active, ready: true, failed: false, toggle });
  flush();
  click(id);
  expect(active).toBe(true);
  expect(screen.getByTestId(id).textContent).toBe('Remove from saved');
  expect(screen.getByText('Saved on this device.')).toBeDefined();
  tick();
  expect(ply()).toBe(1);
  click(id);
  expect(active).toBe(false);
  expect(screen.getByTestId(id).textContent).toBe('Save game');
  click('game-session-resume');
  tick();
  expect(ply()).toBe(1);
});

test('a failed bookmark write reports the error and allows an explicit retry', () => {
  const { click, setBookmark } = mountScreen();
  const id = 'game-history-bookmark';
  let attempts = 0;
  const toggle = () => {
    attempts++;
    setBookmark(
      (previous) =>
        previous && {
          ...previous,
          active: attempts > 1,
          failed: attempts === 1,
        }
    );
  };
  setBookmark({ active: false, ready: true, failed: false, toggle });
  click('game-session-commands');
  click(id);
  const failure = 'Couldn’t update saved games on this device. Try again.';
  expect(screen.getByText(failure)).toBeDefined();
  expect(screen.getByTestId(id).textContent).toBe('Save game');
  expect(attempts).toBe(1);
  click(id);
  expect(attempts).toBe(2);
  expect(screen.queryByText(failure)).toBeNull();
  expect(screen.getByTestId(id).textContent).toBe('Remove from saved');
});

test('a failed bookmark read retries without changing the existing saved game', () => {
  const { click, setBookmark } = mountScreen();
  const id = 'game-history-bookmark';
  let reads = 0;
  let writes = 0;
  const toggle = () => {
    writes++;
  };
  const retry = () => {
    reads++;
    setBookmark((previous) => previous && { ...previous, ready: false });
  };
  setBookmark({
    active: false,
    ready: true,
    failed: false,
    loadFailed: true,
    retry,
    toggle,
  });
  click('game-session-commands');
  const failure = 'Couldn’t load saved games on this device.';
  expect(screen.getByText(failure)).toBeDefined();
  expect(screen.getByTestId(id).textContent).toBe('Retry loading saved games');
  expect(reads).toBe(0);
  click(id);
  click(id);
  expect(reads).toBe(1);
  expect(writes).toBe(0);
  setBookmark({ active: true, ready: true, failed: false, toggle });
  flush();
  expect(screen.queryByText(failure)).toBeNull();
  expect(screen.getByTestId(id).textContent).toBe('Remove from saved');
  click(id);
  expect(writes).toBe(1);
  expect(reads).toBe(1);
});
