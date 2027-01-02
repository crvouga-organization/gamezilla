#!/usr/bin/env bun
// @io-wall-ok clock timers random network environment
import { writeFileSync } from 'node:fs';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import type { PlanetScaleTierId } from '@product/infra-cost-shared/infra-cost-model';
import {
  assertEmptyDatabase,
  QUERY_MAP,
  readCfIfConfigured,
  readDatabaseMeters,
  subtractDbMeters,
} from './m3-load-test-meters';
import {
  type ActionSample,
  ALLOWED_LOAD_TEST_ORIGIN,
  aggregateActionSamples,
  assertTestApiOrigin,
  comparePredictedVsActual,
  formatReportMarkdown,
  type LoadTestReport,
  planLichessAction,
} from './m3-load-test-model';
import { buildLoadTestQuote, HARD_BUDGET_CAP_USD } from './m3-load-test-quote';

export {
  ALLOWED_LOAD_TEST_ORIGIN,
  aggregateActionSamples,
  assertTestApiOrigin,
  comparePredictedVsActual,
  formatReportMarkdown,
  type LichessAction,
  lichessWorkloadWeights,
  percentile,
  planLichessAction,
} from './m3-load-test-model';

const MAX_ACTION_DELAY_MS = 2_000;
const REQUEST_TIMEOUT_MS = 15_000;
const SYNTHETIC_CALLBACK = `${ALLOWED_LOAD_TEST_ORIGIN}/sso-callback`;
const DEFAULT_MOVES = [
  'e2e4',
  'e7e5',
  'g1f3',
  'b8c6',
  'f1c4',
  'g8f6',
  'd2d3',
  'f8c5',
] as const;

type Session = {
  readonly bearerToken: string;
  readonly deviceId: string;
  seq: number;
};

type HttpMetrics = {
  readonly ok: boolean;
  readonly status: number;
  readonly bytesSent: number;
  readonly bytesReceived: number;
  readonly body: string;
};

async function measuredHttp(
  url: string,
  init: RequestInit
): Promise<HttpMetrics> {
  const bytesSent =
    typeof init.body === 'string'
      ? Buffer.byteLength(init.body, 'utf8')
      : init.body instanceof Uint8Array
        ? init.body.byteLength
        : 0;
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const payload = new Uint8Array(await res.arrayBuffer());
    return {
      ok: res.ok,
      status: res.status,
      bytesSent,
      bytesReceived: payload.byteLength,
      body: Buffer.from(payload).toString('utf8'),
    };
  } catch {
    return { ok: false, status: 0, bytesSent, bytesReceived: 0, body: '' };
  }
}

function authHeaders(session: Session): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    'x-anon-id': session.deviceId,
    Authorization: `Bearer ${session.bearerToken}`,
  };
}

async function signInPlayer(
  origin: string,
  monitorToken: string
): Promise<Session | null> {
  const res = await measuredHttp(`${origin}/api/auth/synthetic-monitor`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${monitorToken}`,
    },
    body: JSON.stringify({ callbackUrl: SYNTHETIC_CALLBACK }),
  });
  if (!res.ok) return null;
  const parsed = JSON.parse(res.body) as {
    bearerToken?: string;
    token?: string;
  };
  const bearerToken = parsed.bearerToken ?? parsed.token ?? '';
  return bearerToken.length === 0
    ? null
    : { bearerToken, deviceId: crypto.randomUUID(), seq: 1 };
}

async function postQuery(
  origin: string,
  session: Session,
  queries: readonly {
    readonly name: string;
    readonly params?: Readonly<Record<string, unknown>>;
  }[]
): Promise<HttpMetrics> {
  return measuredHttp(`${origin}/api/query`, {
    method: 'POST',
    headers: authHeaders(session),
    body: JSON.stringify({ queries }),
  });
}

async function postMutation(
  origin: string,
  session: Session,
  name: string,
  args: Readonly<Record<string, unknown>>
): Promise<HttpMetrics> {
  const seq = session.seq;
  session.seq += 1;
  return measuredHttp(`${origin}/api/mutations`, {
    method: 'POST',
    headers: authHeaders(session),
    body: JSON.stringify({
      mutations: [
        {
          id: crypto.randomUUID(),
          name,
          args: JSON.stringify(args),
          clientId: session.deviceId,
          seq,
          createdAt: new Date().toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  });
}

async function openRoomSocket(input: {
  readonly origin: string;
  readonly session: Session;
  readonly topic: string;
  readonly moduleName: string;
  readonly framesToSend: number;
}) {
  const ticketRes = await measuredHttp(`${input.origin}/api/room/ticket`, {
    method: 'POST',
    headers: authHeaders(input.session),
    body: JSON.stringify({ topic: input.topic }),
  });
  let bytesSent = ticketRes.bytesSent;
  let bytesReceived = ticketRes.bytesReceived;
  const fail = {
    httpRequests: 1,
    wsConnections: 0,
    wsMessagesSent: 0,
    wsMessagesReceived: 0,
    bytesSent,
    bytesReceived,
    ok: false,
  };
  if (!ticketRes.ok) return fail;
  const { ticket } = JSON.parse(ticketRes.body) as { ticket?: string };
  if (!ticket) return fail;
  const wsUrl = new URL(`${input.origin.replace(/^https:/, 'wss:')}/api/room`);
  wsUrl.searchParams.set('topic', input.topic);
  wsUrl.searchParams.set('module', input.moduleName);
  wsUrl.searchParams.set('ticket', ticket);
  wsUrl.searchParams.set('anonId', input.session.deviceId);
  let wsMessagesSent = 0;
  let wsMessagesReceived = 0;
  const ok = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 5_000);
    const socket = new WebSocket(wsUrl.toString());
    socket.addEventListener('message', (event) => {
      wsMessagesReceived += 1;
      bytesReceived += Buffer.byteLength(String(event.data), 'utf8');
    });
    socket.addEventListener('open', () => {
      for (let i = 0; i < input.framesToSend; i += 1) {
        socket.send('ping');
        wsMessagesSent += 1;
        bytesSent += 4;
      }
      setTimeout(() => {
        clearTimeout(timer);
        socket.close();
        resolve(true);
      }, 250);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
  return {
    httpRequests: 1,
    wsConnections: 1,
    wsMessagesSent,
    wsMessagesReceived,
    bytesSent,
    bytesReceived,
    ok,
  };
}

function addHttp(
  acc: { http: number; sent: number; recv: number; ok: boolean },
  res: HttpMetrics
): void {
  acc.http += 1;
  acc.sent += res.bytesSent;
  acc.recv += res.bytesReceived;
  acc.ok = acc.ok && res.ok;
}

async function runQueryAction(
  origin: string,
  session: Session,
  action: keyof typeof QUERY_MAP
): Promise<ActionSample> {
  const start = performance.now();
  const res = await postQuery(origin, session, QUERY_MAP[action]);
  return {
    action,
    ok: res.ok,
    httpRequests: 1,
    bytesSent: res.bytesSent,
    bytesReceived: res.bytesReceived,
    latencyMs: performance.now() - start,
  };
}

async function runOnlineMatch(
  origin: string,
  p1: Session,
  p2: Session
): Promise<ActionSample> {
  const start = performance.now();
  const acc = { http: 0, sent: 0, recv: 0, ok: true };
  const [seek1, seek2] = await Promise.all([
    postMutation(origin, p1, 'findChessOpponent', {
      requestId: crypto.randomUUID(),
      timeControl: '5+0',
    }),
    postMutation(origin, p2, 'findChessOpponent', {
      requestId: crypto.randomUUID(),
      timeControl: '5+0',
    }),
  ]);
  addHttp(acc, seek1);
  addHttp(acc, seek2);
  const gameId = crypto.randomUUID();
  const [ws1, ws2] = await Promise.all([
    openRoomSocket({
      origin,
      session: p1,
      topic: `chess-match:${gameId}`,
      moduleName: 'chess-match',
      framesToSend: 4,
    }),
    openRoomSocket({
      origin,
      session: p2,
      topic: `chess-match:${gameId}`,
      moduleName: 'chess-match',
      framesToSend: 4,
    }),
  ]);
  acc.http += ws1.httpRequests + ws2.httpRequests;
  acc.sent += ws1.bytesSent + ws2.bytesSent;
  acc.recv += ws1.bytesReceived + ws2.bytesReceived;
  for (const [idx, uci] of DEFAULT_MOVES.entries()) {
    const moveRes = await postMutation(
      origin,
      idx % 2 === 0 ? p1 : p2,
      'playMultiplayerMove',
      { gameId, requestId: crypto.randomUUID(), revision: idx, uci }
    );
    addHttp(acc, moveRes);
  }
  addHttp(
    acc,
    await postMutation(origin, p2, 'resignMultiplayer', {
      gameId,
      requestId: crypto.randomUUID(),
    })
  );
  return {
    action: 'onlineMatch',
    ok: acc.ok && ws1.ok && ws2.ok,
    httpRequests: acc.http,
    wsConnections: ws1.wsConnections + ws2.wsConnections,
    wsMessagesSent: ws1.wsMessagesSent + ws2.wsMessagesSent,
    wsMessagesReceived: ws1.wsMessagesReceived + ws2.wsMessagesReceived,
    bytesSent: acc.sent,
    bytesReceived: acc.recv,
    latencyMs: performance.now() - start,
  };
}

async function runFriendGame(
  origin: string,
  host: Session,
  guest: Session
): Promise<ActionSample> {
  const start = performance.now();
  const acc = { http: 0, sent: 0, recv: 0, ok: true };
  const spaceId = crypto.randomUUID();
  addHttp(acc, await postMutation(origin, host, 'startSpace', { spaceId }));
  addHttp(acc, await postMutation(origin, guest, 'joinSpace', { spaceId }));
  const [wsHost, wsGuest] = await Promise.all([
    openRoomSocket({
      origin,
      session: host,
      topic: `space:${spaceId}`,
      moduleName: 'space',
      framesToSend: 3,
    }),
    openRoomSocket({
      origin,
      session: guest,
      topic: `space:${spaceId}`,
      moduleName: 'space',
      framesToSend: 3,
    }),
  ]);
  acc.http += wsHost.httpRequests + wsGuest.httpRequests;
  acc.sent += wsHost.bytesSent + wsGuest.bytesSent;
  acc.recv += wsHost.bytesReceived + wsGuest.bytesReceived;
  addHttp(acc, await postMutation(origin, host, 'stopSpace', { spaceId }));
  return {
    action: 'friendGame',
    ok: acc.ok && wsHost.ok && wsGuest.ok,
    httpRequests: acc.http,
    wsConnections: wsHost.wsConnections + wsGuest.wsConnections,
    wsMessagesSent: wsHost.wsMessagesSent + wsGuest.wsMessagesSent,
    wsMessagesReceived: wsHost.wsMessagesReceived + wsGuest.wsMessagesReceived,
    bytesSent: acc.sent,
    bytesReceived: acc.recv,
    latencyMs: performance.now() - start,
  };
}

function readConfigFromEnv(): {
  readonly origin: string;
  readonly players: number;
  readonly durationMinutes: number;
  readonly monitorToken: string;
  readonly clusterSize: PlanetScaleTierId;
  readonly budgetCapUsd: number;
  readonly readUrl: string;
} {
  const originUrl = assertTestApiOrigin(process.env['M3_API_ORIGIN'] ?? '');
  const monitorToken = process.env['M3_EPHEMERAL_MONITOR_TOKEN']?.trim() ?? '';
  if (!monitorToken) throw new Error('M3_EPHEMERAL_MONITOR_TOKEN is required');
  const rawTier = process.env['M3_CLUSTER_SIZE'];
  const clusterSize: PlanetScaleTierId =
    rawTier === 'PS_10' || rawTier === 'PS_DEV_AWS_ARM' ? rawTier : 'PS_20';
  return {
    origin: originUrl.origin,
    players: Number(process.env['M3_SIMULATED_PLAYERS'] ?? '50'),
    durationMinutes: Number(process.env['M3_DURATION_MINUTES'] ?? '60'),
    monitorToken,
    clusterSize,
    budgetCapUsd: Number(
      process.env['M3_BUDGET_CAP_USD'] ?? String(HARD_BUDGET_CAP_USD)
    ),
    readUrl: process.env['OBS_READONLY_DATABASE_URL']?.trim() ?? '',
  };
}

async function runPlayerPair(input: {
  readonly origin: string;
  readonly p1: Session;
  readonly p2: Session;
  readonly deadlineMs: number;
  readonly samples: ActionSample[];
}): Promise<void> {
  while (Date.now() < input.deadlineMs) {
    const action = planLichessAction(Math.random());
    if (action === 'onlineMatch')
      input.samples.push(
        await runOnlineMatch(input.origin, input.p1, input.p2)
      );
    else if (action === 'friendGame')
      input.samples.push(await runFriendGame(input.origin, input.p1, input.p2));
    else
      input.samples.push(await runQueryAction(input.origin, input.p1, action));
    const remaining = input.deadlineMs - Date.now();
    if (remaining <= 0) break;
    await Bun.sleep(
      Math.min(
        remaining,
        Math.max(250, Math.round(Math.random() * MAX_ACTION_DELAY_MS))
      )
    );
  }
}

async function main(): Promise<void> {
  const cfg = readConfigFromEnv();
  const quote = buildLoadTestQuote({
    players: cfg.players,
    durationMinutes: cfg.durationMinutes,
    clusterSize: cfg.clusterSize,
    budgetCapUsd: cfg.budgetCapUsd,
  });
  if (!quote.withinCap) throw new Error('quote exceeds approved budget cap');
  if (cfg.readUrl) await assertEmptyDatabase(cfg.readUrl);
  const databaseBefore = cfg.readUrl
    ? await readDatabaseMeters(cfg.readUrl).catch(() => null)
    : null;
  const startedAt = new Date().toISOString();
  const deadlineMs = Date.now() + cfg.durationMinutes * 60_000;
  const pairCount = Math.max(1, Math.floor(cfg.players / 2));
  const sessions = await Promise.all(
    Array.from({ length: pairCount * 2 }, () =>
      signInPlayer(cfg.origin, cfg.monitorToken)
    )
  );
  const valid = sessions.filter((s): s is Session => s !== null);
  const samples: ActionSample[] = [];
  await Promise.all(
    Array.from({ length: Math.floor(valid.length / 2) }, (_, i) => {
      const p1 = valid[i * 2];
      const p2 = valid[i * 2 + 1];
      return p1 && p2
        ? runPlayerPair({ origin: cfg.origin, p1, p2, deadlineMs, samples })
        : Promise.resolve();
    })
  );
  const endedAt = new Date().toISOString();
  const cloudflare = await readCfIfConfigured(startedAt, endedAt);
  const database = cfg.readUrl
    ? await readDatabaseMeters(cfg.readUrl).catch(() => null)
    : null;
  const report: LoadTestReport = {
    apiOrigin: cfg.origin,
    startedAt,
    endedAt,
    players: cfg.players,
    durationMinutes: cfg.durationMinutes,
    quote,
    actions: aggregateActionSamples(samples),
    cloudflare,
    database,
    databaseBefore,
    deltas: comparePredictedVsActual(
      quote,
      cloudflare,
      subtractDbMeters(database, databaseBefore)
    ),
  };
  const outFile = process.env['M3_REPORT_PATH']?.trim();
  if (outFile) writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(formatReportMarkdown(report));
}

if (import.meta.main) await main();
