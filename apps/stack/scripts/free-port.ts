// @io-wall-ok network

import { monotonicClock } from '@platform/clock-shared/wall';
import {
  wallSleep,
  wallTimeoutSignal,
} from '@platform/clock-shared/wall-timers';
import {
  nextOwnerPort,
  recordOwnerPort,
} from '@platform/dev-owner-server/dev-owner-ports';
import { globalHttpFetch } from '@platform/http-client-shared/global';

export type PortReservation = {
  readonly port: number;
  release(): Promise<void>;
};

export function reservePort(port = 0): PortReservation {
  const server = Bun.serve({
    port: port || nextOwnerPort(),
    hostname: '127.0.0.1',
    fetch: () => new Response('reserved', { status: 503 }),
  });
  recordOwnerPort(Number(server.url.port));
  let released = false;
  return {
    port: Number(server.url.port),
    async release() {
      if (released) return;
      released = true;
      await server.stop(true);
    },
  };
}

export function plannedPort(port: number): PortReservation {
  return { port, release: () => Promise.resolve() };
}

const RESPONSE_POLL_MS = 40;

type ResponseWait = {
  readonly url: string;
  readonly init?: RequestInit;
  readonly timeoutMs: number;
  readonly accept: (status: number) => boolean;
  readonly failOn?: (response: Response, body: string) => string | null;
};

type ProbeOutcome =
  | { readonly accepted: true }
  | {
      readonly accepted: false;
      readonly detail: string;
    };

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function probeResponse(
  args: ResponseWait,
  remainingMs: number
): Promise<ProbeOutcome> {
  let response: Response;
  try {
    response = await globalHttpFetch(args.url, {
      ...args.init,
      signal: wallTimeoutSignal(Math.min(Math.ceil(remainingMs), 5_000)),
    });
  } catch (error) {
    return { accepted: false, detail: errorDetail(error) };
  }
  if (args.accept(response.status)) {
    await response.body?.cancel();
    return { accepted: true };
  }
  const body = await response.text().catch(errorDetail);
  const fatal = args.failOn?.(response, body) ?? null;
  if (fatal !== null) throw new Error(fatal);
  return {
    accepted: false,
    detail: `HTTP ${String(response.status)} ${body}`,
  };
}

async function waitForResponse(args: ResponseWait): Promise<void> {
  const deadline = monotonicClock.now() + args.timeoutMs;
  const polls = Math.ceil(args.timeoutMs / RESPONSE_POLL_MS);
  let last = 'no response';
  for (let poll = 0; poll < polls; poll++) {
    const remainingMs = deadline - monotonicClock.now();
    if (remainingMs <= 0) break;
    const outcome = await probeResponse(args, remainingMs);
    if (outcome.accepted) return;
    last = outcome.detail;
    const delay = Math.min(RESPONSE_POLL_MS, deadline - monotonicClock.now());
    if (delay > 0) await wallSleep(delay);
  }
  throw new Error(`timed out waiting for ${args.url}: ${last}`);
}

export function waitForHttp(url: string, timeoutMs = 60_000): Promise<void> {
  return waitForResponse({ url, timeoutMs, accept: (status) => status < 500 });
}

export function waitForApiBooted(
  origin: string,
  timeoutMs = 90_000
): Promise<void> {
  return waitForResponse({
    url: `${origin}/api/query`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: [] }),
    },
    timeoutMs,
    accept: (status) => status !== 503 && status < 500,
    failOn: (_response, body) =>
      body.includes('api misconfigured')
        ? `${origin} failed to boot: ${body}`
        : null,
  });
}
