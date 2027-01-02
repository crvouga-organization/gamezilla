import type { MetricContract, SyncCohort } from './metric-contract';

export type SyncTransportOutcome =
  | 'http'
  | 'fallback'
  | 'socket_ok'
  | 'socket_error';

export const SYNC_TRANSPORT_METRIC: MetricContract = {
  name: 'sync.work.transport',
  description:
    'First sync requests by HTTP dispatch or socket response, excluding auth retries and blobs',
  type: 'counter',
  unit: '{request}',
  environmentScoped: true,
  dimensions: {
    'app.sync.stage': ['read', 'write'],
    'app.outcome': ['http', 'fallback', 'socket_ok', 'socket_error'],
  },
};

export const SYNC_TRANSPORT_CAUSES = [
  'socket_ok',
  'socket_error',
  'http_no_pubsub',
  'http_cold_start',
  'http_pending_subscribe',
  'http_mux_not_granted',
  'http_reconnecting',
  'http_live_request_bypass',
  'fallback_rebind',
  'fallback_closed',
  'fallback_too_large',
  'fallback_busy',
] as const;

export type SyncTransportCause = (typeof SYNC_TRANSPORT_CAUSES)[number];

export const SYNC_TRANSPORT_SESSIONS = [
  'interactive_under_60s',
  'interactive_over_60s',
  'automated_under_60s',
  'automated_over_60s',
  'unknown',
] as const;

export type SyncTransportSession = (typeof SYNC_TRANSPORT_SESSIONS)[number];

export const SYNC_TRANSPORT_CAUSE_METRIC: MetricContract = {
  name: 'sync.transport.cause',
  description:
    'First sync requests by transport cause and session age/cohort bucket',
  type: 'counter',
  unit: '{request}',
  environmentScoped: true,
  dimensions: {
    'app.sync.stage': ['read', 'write'],
    'app.sync.cause': SYNC_TRANSPORT_CAUSES,
    'app.sync.session': SYNC_TRANSPORT_SESSIONS,
  },
};

export function syncTransportSession(
  cohort: SyncCohort,
  ageMs: number
): SyncTransportSession {
  const over60s = Number.isFinite(ageMs) && ageMs >= 60_000;
  if (cohort === 'synthetic')
    return over60s ? 'automated_over_60s' : 'automated_under_60s';
  if (cohort === 'foreground' || cohort === 'background')
    return over60s ? 'interactive_over_60s' : 'interactive_under_60s';
  return 'unknown';
}
