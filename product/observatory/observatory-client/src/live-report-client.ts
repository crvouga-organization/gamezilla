import type { LiveReportRPC } from '@product/observatory-server/live-routes';
import type {
  LiveHeartbeat,
  LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { hc } from 'hono/client';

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
