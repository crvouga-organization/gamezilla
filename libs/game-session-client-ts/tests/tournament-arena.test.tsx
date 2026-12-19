import { afterEach, expect, test } from 'bun:test';
import {
  ArenaDuration,
  ArenaTime,
  useArenaExpired,
} from '@libs/game-session-client-ts/tournament-arena';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('the host can choose each Arena duration in minutes', () => {
  const [minutes, change] = createSignal(15);
  renderWithI18n(() => (
    <TaskContext scope="content">
      <ArenaDuration minutes={minutes()} change={change} />
    </TaskContext>
  ));
  expect(
    screen.getByRole('radiogroup', { name: 'Arena duration' })
  ).toBeDefined();
  for (const value of [5, 15, 30, 60]) {
    const option = screen.getByTestId(`tournament-duration-${value}`);
    expect(option.textContent).toContain(`${value} min`);
    fireEvent.click(option);
    flush();
    expect(minutes()).toBe(value);
    expect(option.getAttribute('aria-checked')).toBe('true');
  }
});

function arena(initial?: number) {
  const { clock, timers } = createHarnessClock();
  const [endsAt, setEnd] = createSignal(initial);
  const [closed, close] = createSignal(false);
  let expired = () => false;
  function Arena() {
    expired = useArenaExpired(endsAt);
    return <ArenaTime endsAt={endsAt()} minutes={15} closed={closed()} />;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        <Arena />
      </TaskContext>
    </ClockProvider>
  ));
  const time = () => screen.getByTestId('tournament-arena-time').textContent;
  return { clock, setEnd, close, expired, time, unmount: view.unmount };
}

test('only phase changes are announced as the Arena counts down to the exact deadline', () => {
  const { clock, setEnd, expired, time } = arena();
  const status = screen.getByRole('status');
  expect(time()).toContain('15 min');
  expect(expired()).toBe(false);
  expect(clock.nextDueAt()).toBeNull();
  setEnd(60_250);
  flush();
  expect(time()).toContain('1:01 remaining');
  expect(status.textContent).toBe('Arena in progress.');
  clock.advance(250);
  flush();
  expect(time()).toContain('1:00 remaining');
  clock.advance(59_999);
  flush();
  expect(time()).toContain('0:01 remaining');
  expect(status.textContent).toBe('Arena in progress.');
  expect(expired()).toBe(false);
  clock.advance(1);
  flush();
  expect(expired()).toBe(true);
  expect(status.textContent).toContain('No new games can start');
  expect(status.textContent).toContain('Games already underway still count');
  expect(time()).not.toContain('remaining');
  expect(clock.nextDueAt()).toBeNull();
});

test('replacing or removing the deadline cancels stale timers', () => {
  const { clock, setEnd, expired, time, unmount } = arena(0);
  expect(expired()).toBe(true);
  expect(time()).toContain('No new games');
  setEnd(1_000);
  flush();
  setEnd(61_000);
  flush();
  clock.advance(1_000);
  flush();
  expect(expired()).toBe(false);
  expect(time()).toContain('1:00 remaining');
  setEnd(undefined);
  flush();
  expect(expired()).toBe(false);
  expect(time()).toContain('15 min');
  expect(clock.nextDueAt()).toBeNull();
  setEnd(30_000);
  flush();
  unmount();
  expect(clock.nextDueAt()).toBeNull();
});

test('early closure stops the countdown even before the deadline', () => {
  const { clock, time, close } = arena(300_000);
  close(true);
  flush();
  expect(time()).toContain('No new games');
  expect(time()).not.toContain('remaining');
  expect(clock.nextDueAt()).toBe(300_000);
});
