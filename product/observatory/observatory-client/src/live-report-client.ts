import { useTimers } from '@platform/clock-client/solid';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { useHttpClient } from '@platform/http-context-client/solid';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useClientRequestAuth } from '@product/auth-client/use-client-request-auth';
import { clientAuthHeaders } from '@product/auth-shared/client-request-auth';
import type { LiveReportRPC } from '@product/observatory-server/live-routes';
import { LIVE_WATCH_RENEW_MS } from '@product/observatory-shared/live-reporting';
import type {
  LiveHeartbeat,
  LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';
import { hc } from 'hono/client';
import { onCleanup, untrack } from 'solid-js';

export type LiveReportOptions = {
  readonly baseUrl: string;
  readonly fetch: HttpFetch;
  readonly headers: () => Record<string, string>;
};

export function createLiveReport(options: LiveReportOptions) {
  const rpc = hc<LiveReportRPC>(
    `${options.baseUrl.replace(/\/$/, '')}/api/observatory-live`,
    { fetch: options.fetch, headers: options.headers }
  );
  return {
    async heartbeat(value: LiveHeartbeat): Promise<LiveHeartbeatAnswer | null> {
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
      try {
        await rpc.end.$post();
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function useLiveReportClient() {
  const config = useConfigService();
  const auth = useClientRequestAuth();
  const http = useHttpClient();
  return createLiveReport({
    baseUrl: config.getApiUrl(),
    fetch: http.fetch,
    headers: () => untrack(() => clientAuthHeaders(auth)),
  });
}

export function useWatchedPlace(sessionId: string): void {
  const report = useLiveReportClient();
  const timers = useTimers();
  void report.watch(sessionId);
  const renewal = timers.setInterval(
    () => void report.watch(sessionId),
    LIVE_WATCH_RENEW_MS
  );
  onCleanup(() => timers.clearInterval(renewal));
}
