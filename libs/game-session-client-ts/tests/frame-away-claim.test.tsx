import { afterEach, expect, test } from 'bun:test';
import type { FrameBoard } from '@libs/game-session-client-ts/game-frame-play';
import { FrameStageConditionLine } from '@libs/game-session-client-ts/game-frame-status-view';
import { useFramePlay } from '@libs/game-session-client-ts/use-frame-play';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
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
  return { clock: time.clock, setSince, setAvailable };
}

const line = () => screen.queryByTestId('game-session-away')?.textContent;

test('an earlier absence shows the wait until exactly one minute of play', () => {
  const { clock, setSince } = mountAway();
  expect(line()).toContain('After a minute');
  clock.advance(59_999);
  flush();
  expect(line()).toContain('After a minute');
  clock.advance(1);
  flush();
  expect(line()).toContain('You may claim the win.');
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
  expect(line()).toContain('After a minute');
  expect(clock.nextDueAt()).toBe(clock.now() + 60_000);
  setSince(null);
  flush();
  expect(clock.nextDueAt()).toBeNull();
});
