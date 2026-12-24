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
  readonly screen: () => string | null;
};

function captureScreen(
  options: LiveReportOptions,
  capturedAtMs: number
): { html: string; capturedAtMs: number } | null {
  const html = options.screen();
  return html === null ? null : { html, capturedAtMs };
}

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
    async frame(capturedAtMs: number): Promise<boolean | null> {
      const frame = captureScreen(options, capturedAtMs);
      if (frame === null) return null;
      try {
        const response = await rpc.frame.$post({ json: frame });
        return response.status === 200 ? (await response.json()).kept : null;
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
