import { afterEach, expect, test } from 'bun:test';
import {
  ClockProvider,
  type VisibilityPort,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { useLiveHeartbeatLoop } from '@product/observatory-client/live-session-reporter';
import {
  LIVE_CHANGE_GATHER_MS,
  LIVE_HEARTBEAT_MS,
  LIVE_HEARTBEAT_RETRY_MS,
  LIVE_HIDDEN_GRACE_MS,
  LIVE_WATCH_LEASE_MS,
} from '@product/observatory-shared/live-reporting';
import {
  LIVE_FULL_RETRY_MS,
  type LiveHeartbeat,
} from '@product/observatory-shared/live-session';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function controllableVisibility(initial = true) {
  let visible = initial;
  const listeners = new Set<() => void>();
  const port: VisibilityPort = {
    isVisible: () => visible,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    port,
    setVisible: (next: boolean) => {
      if (visible === next) return;
      visible = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

const BROWSING: LiveHeartbeat = {
  place: 'spaces',
  activity: 'browsing',
  game: null,
};

test('useLiveHeartbeatLoop pauses heartbeats while hidden, resumes on visible, and sends /end on unmount', async () => {
  const time = createHarnessClock();
  const visibility = controllableVisibility(true);
  let heartbeats = 0;
  let ends = 0;

  function Harness() {
    useLiveHeartbeatLoop({
      report: {
        heartbeat: async () => {
          heartbeats += 1;
          return { watched: false };
        },
        end: async () => {
          ends += 1;
          return true;
        },
      },
      activity: () => BROWSING,
    });
    return null;
  }

  const view = render(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility.port}
    >
      <Harness />
    </ClockProvider>
  ));
  flush();
  await settle();
  expect(heartbeats).toBe(1);

  time.clock.advance(LIVE_HEARTBEAT_MS);
  flush();
  await settle();
  expect(heartbeats).toBe(2);

  visibility.setVisible(false);
  time.clock.advance(LIVE_HEARTBEAT_MS * 5);
  flush();
  await settle();
  expect(heartbeats).toBe(2);
  expect(ends).toBe(1);

  visibility.setVisible(true);
  flush();
  await settle();
  expect(heartbeats).toBe(3);

  time.clock.advance(LIVE_HEARTBEAT_MS);
  flush();
  await settle();
  expect(heartbeats).toBe(4);

  view.unmount();
  await settle();
  expect(ends).toBe(2);
});

test('hiding past the grace window and then unmounting without returning sends /end only once', async () => {
  const time = createHarnessClock();
  const visibility = controllableVisibility(true);
  let ends = 0;

  function Harness() {
    useLiveHeartbeatLoop({
      report: {
        heartbeat: async () => ({ watched: false }),
        end: async () => {
          ends += 1;
          return true;
        },
      },
      activity: () => BROWSING,
    });
    return null;
  }

  const view = render(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility.port}
    >
      <Harness />
    </ClockProvider>
  ));
  flush();
  await settle();

  visibility.setVisible(false);
  time.clock.advance(LIVE_HEARTBEAT_MS);
  flush();
  await settle();
  expect(ends).toBe(1);

  view.unmount();
  await settle();
  expect(ends).toBe(1);
});

function reporting(full = false) {
  const time = createHarnessClock();
  const [reporterId, setReporterId] = createSignal<string | null>('alice');
  const [doing, setDoing] = createSignal<LiveHeartbeat>(BROWSING);
  const sent: LiveHeartbeat[] = [];
  let online = true;
  let wanted = (): void => undefined;
  function Harness() {
    useLiveHeartbeatLoop({
      report: {
        heartbeat: async (value) => {
          sent.push(value);
          if (full) return { watched: false, full: true };
          return online ? { watched: false } : null;
        },
        end: async () => true,
      },
      activity: doing,
      reporterId,
      onPlaceWanted: (listener) => {
        wanted = listener;
        return () => undefined;
      },
    });
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Harness />
    </ClockProvider>
  ));
  return {
    sent,
    setDoing,
    setReporterId,
    watch: () => wanted(),
    goOffline: () => {
      online = false;
    },
    pass: async (ms: number) => {
      flush();
      await settle();
      time.clock.advance(ms);
      flush();
      await settle();
    },
  };
}

test('watching ends when the reporting account changes on the same device', async () => {
  const app = reporting();
  await app.pass(0);
  app.watch();
  await app.pass(0);
  expect(app.sent).toHaveLength(2);
  app.setReporterId('bob');
  await app.pass(0);
  app.setDoing({ ...BROWSING, place: 'settings' });
  await app.pass(LIVE_CHANGE_GATHER_MS);
  expect(app.sent).toHaveLength(2);
});

test('moving between screens unwatched sends nothing until the next renewal', async () => {
  const app = reporting();
  await app.pass(0);
  app.setDoing({ ...BROWSING, place: 'settings' });
  await app.pass(LIVE_CHANGE_GATHER_MS);
  app.setDoing({ ...BROWSING, place: 'profile' });
  await app.pass(LIVE_CHANGE_GATHER_MS);
  expect(app.sent).toHaveLength(1);
  await app.pass(LIVE_HEARTBEAT_MS);
  expect(app.sent.map(({ place }) => place)).toEqual(['spaces', 'profile']);
});

test('someone watched reports where they are and each move at once, until the watch lapses', async () => {
  const app = reporting();
  await app.pass(0);
  app.setDoing({ ...BROWSING, place: 'settings' });
  await app.pass(0);
  app.watch();
  await app.pass(0);
  app.setDoing({ ...BROWSING, place: 'profile' });
  await app.pass(0);
  expect(app.sent.map(({ place }) => place)).toEqual([
    'spaces',
    'settings',
    'profile',
  ]);
  await app.pass(LIVE_WATCH_LEASE_MS);
  app.setDoing({ ...BROWSING, place: 'other' });
  await app.pass(LIVE_CHANGE_GATHER_MS);
  expect(app.sent).toHaveLength(3);
});

test('a new activity is reported once it settles, and a failed report is tried again after a minute', async () => {
  const app = reporting();
  await app.pass(0);
  app.goOffline();
  app.setDoing({ ...BROWSING, activity: 'looking', game: 'Chess' });
  await app.pass(LIVE_CHANGE_GATHER_MS - 1);
  app.setDoing({ ...BROWSING, activity: 'playing', game: 'Chess' });
  await app.pass(LIVE_CHANGE_GATHER_MS);
  expect(app.sent.map(({ activity }) => activity)).toEqual([
    'browsing',
    'playing',
  ]);
  await app.pass(LIVE_HEARTBEAT_RETRY_MS);
  expect(app.sent).toHaveLength(3);
});

test('an app turned away because the list is full stays quiet for an hour, whatever the person does', async () => {
  const app = reporting(true);
  await app.pass(0);
  app.setDoing({ ...BROWSING, activity: 'playing' });
  await app.pass(LIVE_CHANGE_GATHER_MS);
  await app.pass(LIVE_FULL_RETRY_MS - LIVE_CHANGE_GATHER_MS - 1);
  expect(app.sent).toHaveLength(1);
  await app.pass(1);
  expect(app.sent).toHaveLength(2);
});

function mountVisibleReporter() {
  const time = createHarnessClock();
  const visibility = controllableVisibility(true);
  const [doing, setDoing] = createSignal<LiveHeartbeat>(BROWSING);
  const sent: LiveHeartbeat[] = [];
  let wanted = (): void => undefined;
  function Harness() {
    useLiveHeartbeatLoop({
      report: {
        heartbeat: async (value) => {
          sent.push(value);
          return { watched: false };
        },
        end: async () => true,
      },
      activity: doing,
      onPlaceWanted: (listener) => {
        wanted = listener;
        return () => undefined;
      },
    });
    return null;
  }
  const view = render(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility.port}
    >
      <Harness />
    </ClockProvider>
  ));
  return { time, visibility, setDoing, sent, watch: () => wanted(), view };
}

test('a brief hide before the grace window skips redundant heartbeats while reporting activity changes or watched returns', async () => {
  const app = mountVisibleReporter();
  flush();
  await settle();
  expect(app.sent).toHaveLength(1);

  app.visibility.setVisible(false);
  app.time.clock.advance(LIVE_HIDDEN_GRACE_MS - 1_000);
  app.visibility.setVisible(true);
  flush();
  await settle();
  expect(app.sent).toHaveLength(1);

  app.time.clock.advance(LIVE_HEARTBEAT_MS - LIVE_HIDDEN_GRACE_MS + 1_000);
  flush();
  await settle();
  expect(app.sent).toHaveLength(2);

  app.visibility.setVisible(false);
  app.setDoing({ ...BROWSING, activity: 'playing', game: 'Chess' });
  flush();
  app.time.clock.advance(1_000);
  app.visibility.setVisible(true);
  flush();
  await settle();
  expect(app.sent).toHaveLength(3);
  expect(app.sent[2]?.activity).toBe('playing');

  app.watch();
  flush();
  await settle();
  expect(app.sent).toHaveLength(4);
  app.visibility.setVisible(false);
  app.time.clock.advance(1_000);
  app.visibility.setVisible(true);
  flush();
  await settle();
  expect(app.sent).toHaveLength(5);

  app.view.unmount();
});
