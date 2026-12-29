import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  CONNECTION_LOSS_SETTLE_MS,
  createLossAfterFirstConnection,
  createSettledConnectionLoss,
} from '@product/game-session-client/settled-connection-loss';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function Reading(props: {
  readonly lost: () => boolean;
  readonly afterFirstConnection?: boolean;
  readonly arriving?: () => boolean;
}): JSX.Element {
  const settled =
    props.afterFirstConnection === true
      ? createLossAfterFirstConnection(props.lost, props.arriving)
      : createSettledConnectionLoss(props.lost);
  return (
    <Observation testId="reading">{settled() ? 'lost' : 'live'}</Observation>
  );
}

function mountLoss(
  initial: boolean,
  afterFirstConnection = false,
  arriving = false
) {
  const time = createHarnessClock();
  const [lost, writeLost] = createSignal(initial);
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Reading
        lost={lost}
        afterFirstConnection={afterFirstConnection}
        arriving={() => arriving}
      />
    </ClockProvider>
  ));
  const setLost = (next: boolean): void => {
    writeLost(next);
    flush();
  };
  const reading = (): string | null | undefined =>
    view.container.querySelector('[data-testid="reading"]')?.textContent;
  return { time, setLost, reading };
}

// regression: in-game-reconnecting-flashes-on-blips
test('a connection that returns within the settle time never reads as lost', () => {
  const view = mountLoss(false);
  view.setLost(true);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS - 1);
  expect(view.reading()).toBe('live');
  view.setLost(false);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS * 2);
  expect(view.reading()).toBe('live');
});

// regression: in-game-reconnecting-flashes-on-blips
test('a game that is still connecting does not say it is reconnecting', () => {
  const view = mountLoss(true);
  expect(view.reading()).toBe('live');
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS - 1);
  expect(view.reading()).toBe('live');
  view.setLost(false);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(view.reading()).toBe('live');
});

test('a loss that lasts is reported once the settle time passes and clears at once', () => {
  const view = mountLoss(false);
  view.setLost(true);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(view.reading()).toBe('lost');
  view.setLost(false);
  expect(view.reading()).toBe('live');
  view.setLost(true);
  expect(view.reading()).toBe('live');
});

// regression: game-offline-toast-flashes-on-blips
test('a game that was connected waits out a blip before saying it is offline', () => {
  const view = mountLoss(false, true);
  view.setLost(true);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS - 1);
  expect(view.reading()).toBe('live');
  view.setLost(false);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS * 2);
  expect(view.reading()).toBe('live');
  view.setLost(true);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(view.reading()).toBe('lost');
});

test('a game that never connected says so at once, so waits for a connection still see it', () => {
  const view = mountLoss(true, true);
  expect(view.reading()).toBe('lost');
  view.setLost(false);
  expect(view.reading()).toBe('live');
});

// regression: connection-loss-told-late-while-retrying
test('failed attempts to reconnect do not start the settle time over', () => {
  const time = createHarnessClock();
  const [connection, setConnection] = createSignal({ online: true });
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Reading lost={() => !connection().online} />
    </ClockProvider>
  ));
  const reading = () => view.getByTestId('reading').textContent;
  const attempts = CONNECTION_LOSS_SETTLE_MS / 1_000;
  for (let attempt = 0; attempt < attempts; attempt++) {
    setConnection({ online: false });
    flush();
    expect(reading()).toBe('live');
    time.clock.advance(1_000);
    flush();
  }
  expect(reading()).toBe('lost');
  setConnection({ online: false });
  flush();
  expect(reading()).toBe('lost');
});

test('a game whose first connection is still being set up says so only when none comes', () => {
  const view = mountLoss(true, true, true);
  view.time.clock.advance(CONNECTION_LOSS_SETTLE_MS - 1);
  expect(view.reading()).toBe('live');
  view.time.clock.advance(1);
  expect(view.reading()).toBe('lost');
  view.setLost(false);
  expect(view.reading()).toBe('live');
});
