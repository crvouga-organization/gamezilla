import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { DirectMessages } from '@product/app-module-shared/direct-messages';
import {
  createLiveReport,
  createPatientReport,
} from '@product/observatory-client/live-report-client';
import type {
  LiveHeartbeat,
  LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';

type PubSubMux = NonNullable<DirectMessages['mux']>;
type ObsFrame = Parameters<PubSubMux['sendObs']>[0];

test('live report uses mux obs.beat/obs.end when enabled and falls back to HTTP when disabled', async () => {
  const sent: ObsFrame[] = [];
  const httpCalls: string[] = [];
  let enabled = true;
  const mux: PubSubMux = {
    isEnabled: () => enabled,
    syncRequest: async () => ({ kind: 'http', reason: 'unavailable' }),
    sendObs: (frame) => {
      if (!enabled) return false;
      sent.push(frame);
      return true;
    },
    rebindAuth: () => false,
    onObsFull: () => () => undefined,
    onAuthRevoked: () => () => undefined,
  };
  const report = createLiveReport({
    baseUrl: 'https://api.example.test',
    fetch: async (input) => {
      httpCalls.push(String(input));
      return new Response(JSON.stringify({ watched: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    headers: () => ({}),
    mux,
    now: () => 5_000,
  });

  expect(
    await report.heartbeat({
      place: 'spaces',
      activity: 'browsing',
      game: null,
    })
  ).toEqual({ watched: false });
  expect(await report.end()).toBe(true);
  expect(httpCalls).toEqual([]);
  expect(sent).toEqual([
    {
      op: 'obs.beat',
      place: 'spaces',
      activity: 'browsing',
      game: null,
      ts: 5_000,
    },
    { op: 'obs.end' },
  ]);

  enabled = false;
  await report.heartbeat({ place: 'spaces', activity: 'browsing', game: null });
  await report.end();
  expect(httpCalls).toEqual([
    'https://api.example.test/api/observatory-live/heartbeat',
    'https://api.example.test/api/observatory-live/end',
  ]);
});

test('createPatientReport.noteFull persists backoff so later heartbeats stop hitting the network', async () => {
  let calls = 0;
  const report = createPatientReport({
    kv: new KvImplInMemory(),
    now: () => 1_000,
    report: {
      heartbeat: async (
        _value: LiveHeartbeat
      ): Promise<LiveHeartbeatAnswer | null> => {
        calls += 1;
        return { watched: false };
      },
    },
  });
  report.noteFull();
  await Promise.resolve();
  expect(
    await report.heartbeat({
      place: 'spaces',
      activity: 'browsing',
      game: null,
    })
  ).toEqual({ watched: false, full: true });
  expect(calls).toBe(0);
});

test('live report rebinds mux only when Authorization bearer rotates on an open socket', async () => {
  const rebinds: string[] = [];
  const sent: ObsFrame[] = [];
  let token = 'tok-1';
  const mux: PubSubMux = {
    isEnabled: () => true,
    syncRequest: async () => ({ kind: 'http', reason: 'unavailable' }),
    sendObs: (frame) => {
      sent.push(frame);
      return true;
    },
    rebindAuth: (next) => {
      rebinds.push(next);
      return true;
    },
    onObsFull: () => () => undefined,
    onAuthRevoked: () => () => undefined,
  };
  const report = createLiveReport({
    baseUrl: 'https://api.example.test',
    fetch: async () => {
      throw new Error('Unexpected HTTP fallback');
    },
    headers: () => ({ Authorization: `Bearer ${token}` }),
    mux,
    now: () => 5_000,
  });

  await report.heartbeat({ place: 'spaces', activity: 'browsing', game: null });
  await report.heartbeat({
    place: 'spaces',
    activity: 'playing',
    game: 'chess',
  });
  expect(rebinds).toEqual([]);

  token = 'tok-2';
  await report.heartbeat({
    place: 'spaces',
    activity: 'playing',
    game: 'chess',
  });
  await report.end();
  expect(rebinds).toEqual(['tok-2']);
  expect(sent).toHaveLength(4);
});
