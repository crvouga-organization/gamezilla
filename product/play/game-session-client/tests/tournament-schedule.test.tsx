import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  Schedule,
  useStartReady,
} from '@product/game-session-client/tournament-schedule';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { SyncedClock } from './synced-clock-fixture';

afterEach(cleanup);

const start = Date.UTC(2027, 0, 1, 0, 12, 34, 567);

function registration(initial?: number, serverAheadMs = 0) {
  const i18n = setupI18n({ locale: 'en', messages: { en: {}, fr: {} } });
  const { clock, timers } = createHarnessClock({ startMs: start - 60_000 });
  const [at, change] = createSignal(initial);
  function Registration() {
    const ready = useStartReady(at);
    return <Schedule startsAt={at()} ready={ready()} />;
  }
  render(() => (
    <I18nProvider i18n={i18n}>
      <SyncedClock time={{ clock, timers }} serverAheadMs={serverAheadMs}>
        <TaskContext scope="content">
          <Registration />
        </TaskContext>
      </SyncedClock>
    </I18nProvider>
  ));
  return { clock, change, i18n };
}

function schedule() {
  return (
    screen
      .getByTestId('tournament-schedule')
      .textContent?.replace(/\s+/g, ' ') ?? ''
  );
}

function expected(locale: string, utc = false) {
  return new Date(start)
    .toLocaleString(locale, {
      ...(utc ? { timeZone: 'UTC' } : {}),
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    })
    .replace(/\s+/g, ' ');
}

test('registration leads with the local date and zone, then UTC if different, in the active language', () => {
  const { i18n } = registration(start);
  for (const locale of ['en', 'fr']) {
    i18n.activate(locale);
    flush();
    const local = expected(locale);
    const utc = expected(locale, true);
    expect(schedule()).toContain(local);
    expect(schedule().split(utc)).toHaveLength(2);
    if (local !== utc)
      expect(schedule().indexOf(local)).toBeLessThan(schedule().indexOf(utc));
  }
});

test('the server timestamp stays visible as the host becomes eligible to start', () => {
  const { clock } = registration(start);
  clock.advance(59_999);
  flush();
  expect(schedule()).not.toContain('The start time has arrived.');
  clock.advance(1);
  flush();
  expect(schedule()).toContain('The start time has arrived.');
  expect(schedule()).not.toContain('Waiting for the host');
  expect(schedule()).toContain(expected('en'));
});

test('the host can start on time on a device half a minute slow', () => {
  const { clock } = registration(start, 30_000);
  clock.advance(29_999);
  flush();
  expect(schedule()).not.toContain('The start time has arrived.');
  clock.advance(1);
  flush();
  expect(schedule()).toContain('The start time has arrived.');
});

test('immediate and legacy registrations have no schedule or stale timer', () => {
  const { clock, change } = registration();
  expect(screen.queryByTestId('tournament-schedule')).toBeNull();
  change(start);
  flush();
  expect(schedule()).toContain(expected('en'));
  change(undefined);
  flush();
  expect(clock.pendingOneShotCount()).toBe(0);
  expect(screen.queryByTestId('tournament-schedule')).toBeNull();
});
