import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { FrameBoard } from '@product/game-session-client/game-frame-play';
import { FrameStageConditionLine } from '@product/game-session-client/game-frame-status-view';
import {
  awayOpponent,
  useFramePlay,
} from '@product/game-session-client/use-frame-play';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';

afterEach(cleanup);

const board: FrameBoard = {
  session: () => null,
  position: () => 'fixture:4',
  interactive: () => true,
  orientation: () => 'white',
};

function mountAway() {
  const fixture = pendingFrameModel();
  const time = createHarnessClock({ startMs: 65_000 });
  const [since, setSince] = createSignal<number | null>(0);
  const [available, setAvailable] = createSignal(true);
  fixture.setCurrent({
    ...fixture.initial,
    startedAt: time.clock.now(),
    black: { kind: 'person', person: 'bob' },
  });
  const model = {
    ...fixture.model,
    sharedAvailable: available,
    awaySince: (person: string) => (person === 'bob' ? since() : null),
  };
  renderPendingFrame(() => {
    const play = useFramePlay(model, board, () => true);
    return (
      <FrameStageConditionLine
        connection="online"
        stopped={false}
        play={play()}
      />
    );
  }, time);
  return { clock: time.clock, setSince, setAvailable, fixture, model };
}

const line = () => screen.queryByTestId('game-session-away')?.textContent;
const countdown = () =>
  screen.queryByTestId('game-absence-countdown')?.querySelector('[role=timer]')
    ?.textContent;

test('an absent player stops blocking the status line once a bot takes over', () => {
  const { fixture, clock, model } = mountAway();
  const game: GameSession = {
    ...fixture.initial,
    sides: ['white', 'black', 'red'],
    black: { kind: 'person', person: 'bob' },
    red: { kind: 'person', person: 'carol' },
  };
  fixture.setCurrent(game);
  expect(line()).toContain('is away.');
  expect(line()).not.toContain('waits until');
  expect(clock.nextDueAt()).toBeNull();
  fixture.setMySide(null);
  expect(line()).toBeUndefined();
  fixture.setMySide('white');
  expect(line()).toContain('is away.');
  fixture.setCurrent({ ...game, standIns: ['black'] });
  expect(line()).toBeUndefined();
  expect(awayOpponent(model, 'presence')).toBe('bob');
});

test('an earlier absence shows the wait until exactly one minute of play', () => {
  const { clock, setSince } = mountAway();
  expect(line()).toContain('when the countdown ends');
  expect(countdown()).toBe('1:00');
  clock.advance(59_999);
  flush();
  expect(line()).toContain('when the countdown ends');
  expect(countdown()).toBe('0:01');
  clock.advance(1);
  flush();
  expect(line()).toContain('You may claim the win.');
  expect(countdown()).toBe('');
  setSince(null);
  flush();
  expect(line()).toBeUndefined();
});

test('a pause cancels the timer and a later departure uses its own deadline', () => {
  const { clock, setSince, setAvailable } = mountAway();
  clock.advance(10_000);
  setAvailable(false);
  flush();
  expect(line()).toBeUndefined();
  expect(clock.nextDueAt()).toBeNull();
  clock.advance(60_000);
  setSince(clock.now());
  setAvailable(true);
  flush();
  expect(line()).toContain('when the countdown ends');
  expect(countdown()).toBe('1:00');
  setSince(null);
  flush();
  expect(clock.nextDueAt()).toBeNull();
});
