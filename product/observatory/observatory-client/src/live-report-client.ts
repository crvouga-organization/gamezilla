import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { useHttpClient } from '@platform/http-context-client/solid';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { Kv } from '@platform/kv-shared/interface';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import type { DirectMessages } from '@product/app-module-shared/direct-messages';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useClientRequestAuth } from '@product/auth-client/use-client-request-auth';
import { clientAuthHeaders } from '@product/auth-shared/client-request-auth';
import type { LiveReportRPC } from '@product/observatory-server/live-routes';
import { LIVE_WATCH_RENEW_MS } from '@product/observatory-shared/live-reporting';
import {
  LIVE_FULL_RETRY_MS,
  LIVE_LONGEST_RETRY_MS,
  type LiveHeartbeat,
  type LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';
import { hc } from 'hono/client';
import { type Accessor, untrack } from 'solid-js';

export type LiveReportOptions = {
  readonly baseUrl: string;
  readonly fetch: HttpFetch;
  readonly headers: () => Record<string, string>;
  readonly mux?: DirectMessages['mux'] | undefined;
  readonly getMux?: (() => DirectMessages['mux']) | undefined;
  readonly now?: (() => number) | undefined;
};

function bearerFromHeaders(headers: Record<string, string>): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== 'authorization') continue;
    if (!value.startsWith('Bearer ')) return null;
    const token = value.slice('Bearer '.length).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

export function createLiveReport(options: LiveReportOptions) {
  const rpc = hc<LiveReportRPC>(
    `${options.baseUrl.replace(/\/$/, '')}/api/observatory-live`,
    { fetch: options.fetch, headers: options.headers }
  );
  const currentMux = () => options.getMux?.() ?? options.mux;
  let boundMux: DirectMessages['mux'];
  let boundBearer: string | null = null;
  const syncRotatedBearer = (mux: NonNullable<DirectMessages['mux']>): void => {
    const bearer = bearerFromHeaders(options.headers());
    if (mux !== boundMux) {
      boundMux = mux;
      boundBearer = bearer;
      return;
    }
    if (bearer !== null && bearer !== boundBearer) {
      if (mux.rebindAuth(bearer)) boundBearer = bearer;
    }
  };
  const muxBeat = (value: LiveHeartbeat): boolean => {
    const mux = currentMux();
    if (mux === undefined || options.now === undefined) return false;
    if (mux.isEnabled()) syncRotatedBearer(mux);
    return mux.sendObs({
      op: 'obs.beat',
      place: value.place,
      activity: value.activity,
      game: value.game,
      ts: options.now(),
    });
  };
  return {
    async heartbeat(value: LiveHeartbeat): Promise<LiveHeartbeatAnswer | null> {
      if (muxBeat(value)) return { watched: false };
      try {
        const response = await rpc.heartbeat.$post({ json: value });
        return response.status === 200 ? await response.json() : null;
      } catch {
        return null;
      }
    },
    async watch(sessionId: string): Promise<boolean> {
      try {
        const response = await rpc.watch.$post({ json: { sessionId } });
        return response.status === 200;
      } catch {
        return false;
      }
    },
    async end(): Promise<boolean> {
      const mux = currentMux();
      if (mux !== undefined) {
        if (mux.isEnabled()) syncRotatedBearer(mux);
        if (mux.sendObs({ op: 'obs.end' })) return true;
      }
      try {
        await rpc.end.$post();
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function useLiveReportClient(
  muxOptions?: Pick<LiveReportOptions, 'mux' | 'getMux' | 'now'>
) {
  const config = useConfigService();
  const auth = useClientRequestAuth();
  const http = useHttpClient();
  return createLiveReport({
    baseUrl: config.getApiUrl(),
    fetch: http.fetch,
    headers: () => untrack(() => clientAuthHeaders(auth)),
    ...(muxOptions?.mux === undefined ? {} : { mux: muxOptions.mux }),
    ...(muxOptions?.getMux === undefined ? {} : { getMux: muxOptions.getMux }),
    ...(muxOptions?.now === undefined ? {} : { now: muxOptions.now }),
  });
}

export function useWatchedPlace(
  sessionId: string,
  active: Accessor<boolean>
): () => Promise<boolean> {
  const report = useLiveReportClient();
  const timers = useTimers();
  const request = () => report.watch(sessionId);
  createSteadyEffect(active, (watching) => {
    if (!watching) return;
    void request();
    const renewal = timers.setInterval(
      () => void request(),
      LIVE_WATCH_RENEW_MS
    );
    return () => timers.clearInterval(renewal);
  });
  return request;
}

type TurnedAway = {
  readonly atMs: number;
  readonly waitMs: number;
};

type Heartbeat = (value: LiveHeartbeat) => Promise<LiveHeartbeatAnswer | null>;

type PatientReportArgs<Report> = {
  readonly report: Report;
  readonly kv: Pick<Kv, 'get' | 'put' | 'zap'>;
  readonly now: () => number;
};

const TURNED_AWAY_ROW = asKeyword('observatory/turned-away');
const TURNED_AWAY = jsonKvCodec<TurnedAway>(
  asKeyword('observatory/value'),
  isTurnedAway
);

function isTurnedAway(value: unknown): value is TurnedAway {
  return (
    typeof value === 'object' &&
    value !== null &&
    'atMs' in value &&
    'waitMs' in value &&
    Number.isFinite(value.atMs) &&
    Number.isFinite(value.waitMs)
  );
}

function isWaiting(turnedAway: TurnedAway | null, nowMs: number): boolean {
  if (turnedAway === null) return false;
  const waitedMs = nowMs - turnedAway.atMs;
  return waitedMs >= 0 && waitedMs < turnedAway.waitMs;
}

function waitLonger(before: TurnedAway | null, nowMs: number): TurnedAway {
  const waitMs =
    before === null
      ? LIVE_FULL_RETRY_MS
      : Math.min(2 * before.waitMs, LIVE_LONGEST_RETRY_MS);
  return { atMs: nowMs, waitMs };
}

export function createPatientReport<
  Report extends { readonly heartbeat: Heartbeat },
>({
  kv,
  now,
  report,
}: PatientReportArgs<Report>): Report & { readonly noteFull: () => void } {
  let known: Promise<TurnedAway | null> = kv
    .get(TURNED_AWAY_ROW)
    .then((row) => (row === null ? null : (TURNED_AWAY.decode(row) ?? null)))
    .catch(() => null);

  const persist = (next: TurnedAway | null): void => {
    const saved =
      next === null
        ? kv.zap(TURNED_AWAY_ROW)
        : kv.put(TURNED_AWAY_ROW, TURNED_AWAY.encode(next));
    void saved.catch(() => undefined);
  };

  const remember = (next: TurnedAway | null): void => {
    known = Promise.resolve(next);
    persist(next);
  };

  return {
    ...report,
    noteFull() {
      known = known.then((before) => {
        const next = waitLonger(before, now());
        persist(next);
        return next;
      });
    },
    async heartbeat(value) {
      const before = await known;
      if (isWaiting(before, now())) return { watched: false, full: true };
      const answer = await report.heartbeat(value);
      if (answer?.full === true) remember(waitLonger(before, now()));
      else if (answer !== null && before !== null) remember(null);
      return answer;
    },
  };
}
