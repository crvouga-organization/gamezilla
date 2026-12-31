import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { GameClock } from '@product/game-ui-client/game-clock';
import { render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { SessionTerms } from '../src/game-facts/index';
import { TimeLeft } from '../src/participants';
import { createPlayClock, PlayClock, usePlayClock } from '../src/play-clock';

// regression: game-clock-name-on-generic-span
test('a clock names its timer, and no generic element carries aria-label', () => {
  const mounted = render(() => (
    <GameClock label="White" value="4:12" active ariaLabel="White, 4:12" />
  ));
  try {
    const timer = screen.getByRole('timer');
    expect(timer.getAttribute('aria-label')).toBe('White, 4:12');
    expect(timer.textContent).toContain('4:12');
    for (const named of mounted.container.querySelectorAll('[aria-label]'))
      expect(named.getAttribute('role')).not.toBeNull();
  } finally {
    mounted.unmount();
  }
});

test('the board sees the starting control and expiry of the running clock', () => {
  const [left, setLeft] = createSignal('0:01');
  const clock = createPlayClock(() => undefined);
  function Board() {
    const time = usePlayClock();
    return <span>{time.expired() ? 'expired' : time.control()}</span>;
  }
  const view = renderWithI18n(() => (
    <PlayClock value={clock}>
      <SessionTerms status={{ minutes: 30, increment: 20 }} />
      <TimeLeft
        scope="session"
        side="white"
        name="White"
        running
        remaining={left()}
      />
      <TimeLeft
        scope="session"
        side="black"
        name="Black"
        running={false}
        remaining="0:00"
      />
      <Board />
    </PlayClock>
  ));
  try {
    flush();
    expect(view.container.lastElementChild?.textContent).toBe('30+20');
    setLeft('0:00');
    flush();
    expect(view.container.lastElementChild?.textContent).toBe('expired');
  } finally {
    view.unmount();
  }
});
