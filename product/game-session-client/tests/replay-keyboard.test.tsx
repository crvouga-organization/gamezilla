import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ReviewMoves } from '@platform/game-ui-client/game-subject';
import { SessionState } from '@platform/ui-semantic-client/semantic-session';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(mode: 'replay' | 'live' | 'read-only' = 'replay') {
  const { clock, timers } = createHarnessClock();
  const [ply, seek] = createSignal(1);
  const [covered, cover] = createSignal(false);
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
        <SessionState value={{ content: null, readOnly: mode === 'read-only' }}>
          {mode === 'live' ? (
            <ReviewMoves
              source="live"
              following={false}
              returnLive={() => seek(4)}
              total={4}
              ply={ply()}
              onSeek={seek}
            />
          ) : (
            <ReviewMoves source="replay" total={4} ply={ply()} onSeek={seek} />
          )}
          <Surface
            purpose="review"
            visible={covered()}
            onClose={() => cover(false)}
            title="Game details"
          >
            Record
          </Surface>
        </SessionState>
      </TaskContext>
    </ClockProvider>
  ));
  const tick = () => {
    clock.advance(1200);
    flush();
  };
  return { ply, container, tick, cover };
}

function prevented(
  key: string,
  target: HTMLElement | Document = document,
  options: KeyboardEventInit = {}
) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  flush();
  return event.defaultPrevented;
}

test('Space starts, pauses and restarts replay while plain navigation seeks and pauses it', () => {
  const { ply, tick } = mount();
  expect(prevented(' ')).toBe(true);
  tick();
  expect(ply()).toBe(2);
  expect(prevented(' ')).toBe(true);
  tick();
  expect(ply()).toBe(2);
  expect(prevented('End')).toBe(true);
  expect(ply()).toBe(4);
  expect(prevented(' ')).toBe(true);
  expect(ply()).toBe(0);
  expect(prevented('ArrowRight')).toBe(true);
  tick();
  expect(ply()).toBe(1);
  expect(prevented('ArrowLeft')).toBe(true);
  expect(ply()).toBe(0);
  prevented('End');
  expect(prevented('Home')).toBe(true);
  expect(ply()).toBe(0);
});

test('repeated or modified Space never toggles playback', () => {
  const { ply, tick } = mount();
  for (const options of [
    { shiftKey: true },
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true },
  ]) {
    expect(prevented(' ', document, options)).toBe(false);
  }
  tick();
  expect(ply()).toBe(1);
  prevented(' ');
  prevented(' ', document, { repeat: true });
  tick();
  expect(ply()).toBe(2);
});

test('composition and already handled keyboard input leave replay alone', () => {
  const { ply, tick } = mount();
  for (const key of [' ', 'ArrowRight']) {
    expect(prevented(key, document, { isComposing: true })).toBe(false);
    const handled = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
    });
    handled.preventDefault();
    document.dispatchEvent(handled);
    flush();
    tick();
    expect(ply()).toBe(1);
  }
});

function expectNativeKeys(target: HTMLElement | Document) {
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', ' ']) {
    expect(prevented(key, target)).toBe(false);
  }
}

test('editing a text field during playback neither seeks nor pauses the record', () => {
  const { container, ply, tick } = mount();
  fireEvent.click(screen.getByTestId('game-history-review-play'));
  flush();
  const field = container.appendChild(document.createElement('input'));
  field.focus();
  expect(field).toHaveFocus();
  fireEvent.input(field, { target: { value: 'move 2' } });
  expectNativeKeys(field);
  expect(ply()).toBe(1);
  tick();
  expect(ply()).toBe(2);
});

test.each(['grid', 'slider', 'region'])(
  'a focused %s keeps its native navigation and Space',
  (role) => {
    const { container, ply, tick } = mount();
    const widget = container.appendChild(document.createElement('div'));
    widget.setAttribute('role', role);
    const target =
      role === 'grid'
        ? widget.appendChild(document.createElement('button'))
        : widget;
    target.tabIndex = 0;
    target.focus();
    expect(target).toHaveFocus();
    expectNativeKeys(target);
    tick();
    expect(ply()).toBe(1);
  }
);

test('Space on the speed button stays available for native activation', () => {
  const { ply, tick } = mount();
  const speed = screen.getByTestId('game-history-review-speed');
  speed.focus();
  expect(speed).toHaveFocus();
  expect(prevented(' ', speed)).toBe(false);
  tick();
  expect(ply()).toBe(1);
});

test('a modal keeps keyboard commands away from the replay underneath', () => {
  const { ply, tick, cover } = mount();
  cover(true);
  flush();
  expect(screen.getByRole('dialog', { name: 'Game details' })).toBeDefined();
  expectNativeKeys(document);
  tick();
  expect(ply()).toBe(1);
});

test('read-only controls leave replay shortcuts unclaimed', () => {
  const { ply, tick } = mount('read-only');
  expectNativeKeys(document);
  tick();
  expect(ply()).toBe(1);
});

// regression: first-review-ignores-arrow-keys
test('the first review steps with the same keys as history, and Space stays free', () => {
  const { ply } = mount('live');
  expect(prevented(' ')).toBe(false);
  expect(prevented('ArrowRight')).toBe(true);
  expect(ply()).toBe(2);
  expect(prevented('ArrowLeft')).toBe(true);
  expect(ply()).toBe(1);
  expect(prevented('Home')).toBe(true);
  expect(ply()).toBe(0);
  expect(prevented('End')).toBe(true);
  expect(ply()).toBe(4);
  expect(
    screen
      .getByTestId('game-session-review-back')
      .getAttribute('aria-keyshortcuts')
  ).toBe('ArrowLeft');
});

test('replay controls announce their keyboard shortcuts', () => {
  mount();
  const keys = {
    first: 'Home',
    back: 'ArrowLeft',
    forward: 'ArrowRight',
    last: 'End',
    play: 'Space',
  };
  for (const [id, key] of Object.entries(keys)) {
    expect(
      screen
        .getByTestId('game-history-review-' + id)
        .getAttribute('aria-keyshortcuts')
    ).toBe(key);
  }
});
