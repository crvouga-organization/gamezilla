// @io-wall-ok random network filesystem environment

import { globalHttpFetch } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import { createStripeClient } from '@platform/payments-stripe-server/stripe-subscription';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { platformSocket } from '@platform/pubsub-websocket-shared/socket';
import { timerBackoff } from '@platform/sql-client-shared/conflict-retry';
import { realTimeRuntime } from '@platform/test-runtime-shared/real-time-runtime';
import type {
  Ports,
  Runtime,
  Session,
} from '@platform/test-runtime-shared/runtime-types';
import { STACK_BILLING_TEST_KEY } from '@product/app-module-shared/harness-constants';
import { localRoomDraws } from '@product/room-app-shared/local-room-draws';
import { localRoomService } from '@product/room-app-shared/local-room-service';
import type { HarnessComposition } from './composition';
import type { ProductExtra } from './ports';
import { ensureRealStack } from './real-stack';
import { drawRunTag } from './run-scope';
import { openHarnessServerSqlFromSeedBytes } from './sql';
import type { HarnessSql } from './sql-types';

export type BunWebviewRuntimeOptions = {
  readonly composition: HarnessComposition;
};

type WebviewMode = 'seeded' | 'real' | 'stack';

function resolveMode(): WebviewMode {
  const mode = process.env['HARNESS_MODE']?.trim();
  if (mode === 'stack') return 'stack';
  if (mode === 'real' || mode === 'max') return 'real';
  return 'seeded';
}

async function openSeededServerSql(
  composition: HarnessComposition
): Promise<HarnessSql> {
  const { wallClock } = await import('@platform/clock-shared/wall');
  const { ensureHarnessEmulatesPostgresSeed } = await import(
    './boot-harness-emulates-postgres'
  );
  return openHarnessServerSqlFromSeedBytes(
    'harness_server',
    wallClock,
    (await ensureHarnessEmulatesPostgresSeed(composition)).seedBytes
  );
}

async function openRealPostgresSql(
  composition: HarnessComposition
): Promise<HarnessSql> {
  const { isolatedPostgres } = await import('./isolated-postgres');
  await ensureRealStack();
  const { postgresHandle } = await import('./postgres-handle');
  return postgresHandle(await isolatedPostgres(composition));
}

async function readRoomToken(dataDir: string): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  return await readFile(join(dataDir, 'room-service.token'), 'utf8');
}

function openStackServerEvents(
  session: Session,
  apiOrigin: string,
  roomToken: string
) {
  const serverEvents = createWebSocketPubSub({
    url: `${apiOrigin.replace(/^http/, 'ws')}/__pubsub-hub/service`,
    credentials: () => Promise.resolve({ serviceToken: roomToken.trim() }),
    openSocket: platformSocket(WebSocket),
    timers: session.ports.timers,
    random: session.ports.random,
    logger: createLogger({
      name: 'stack-fixtures',
      now: session.ports.clock.now,
    }),
  });
  session.onDispose(() => serverEvents.close());
  return serverEvents;
}

function openStackRooms(
  apiOrigin: string,
  roomToken: string
): Pick<ProductExtra, 'serverRooms' | 'chooseRoomDraws'> {
  return {
    serverRooms: localRoomService(apiOrigin, roomToken, globalHttpFetch),
    chooseRoomDraws: localRoomDraws(apiOrigin, roomToken, globalHttpFetch),
  };
}

async function openStackExtra(
  session: Session
): Promise<
  Pick<
    ProductExtra,
    | 'sql'
    | 'ui'
    | 'http'
    | 'serverEvents'
    | 'serverRooms'
    | 'chooseRoomDraws'
    | 'checkpointSqlFormat'
    | 'stackStripe'
  >
> {
  const { readStackAddresses } = await import('./stack-manifest');
  const { openStackSql } = await import('./postgres-handle');
  const addresses = await readStackAddresses();
  const roomToken = await readRoomToken(addresses.dataDir);
  const accountTag = drawRunTag(() => crypto.randomUUID().slice(0, 8));
  const serverEvents = openStackServerEvents(
    session,
    addresses.apiOrigin,
    roomToken
  );
  process.env['VITE_API_URL'] = addresses.apiOrigin;
  return {
    serverEvents,
    ...openStackRooms(addresses.apiOrigin, roomToken),
    stackStripe: createStripeClient(STACK_BILLING_TEST_KEY, {
      origin: addresses.billingOrigin,
      fetch: globalHttpFetch,
    }),
    checkpointSqlFormat: 'logical',
    sql: await openStackSql(
      addresses.databaseUrl,
      timerBackoff({
        setTimeout: (fn, ms) => session.ports.timers.setTimeout(fn, ms),
        random: session.ports.random,
      })
    ),
    ui: {
      kind: 'bun-webview' as const,
      webOrigin: addresses.webOrigin,
    },
    http: {
      kind: 'stack' as const,
      origin: addresses.apiOrigin,
      idpOrigins: addresses.idpOrigins,
      billingOrigin: addresses.billingOrigin,
      accountTag,
    },
  };
}

export function bunWebviewRuntime(
  opts: BunWebviewRuntimeOptions
): Runtime<Ports & ProductExtra> {
  const mode = resolveMode();
  return realTimeRuntime({
    network: mode === 'seeded' ? 'model' : 'none',
  }).with(async (session) => {
    if (mode === 'stack') {
      return {
        ...(await openStackExtra(session)),
        drainServerHttp: { current: () => Promise.resolve() },
      };
    }
    const sql =
      mode === 'real'
        ? await openRealPostgresSql(opts.composition)
        : await openSeededServerSql(opts.composition);
    const webOrigin =
      process.env['HARNESS_WEB_ORIGIN'] ?? 'http://127.0.0.1:8081';
    const apiOrigin = process.env['VITE_API_URL'] ?? 'http://127.0.0.1:8787';
    return {
      sql,
      ...(mode === 'real' ? { checkpointSqlFormat: 'logical' as const } : {}),
      ui: {
        kind: 'bun-webview' as const,
        webOrigin,
      },
      http: { kind: 'localhost' as const, origin: apiOrigin },
      drainServerHttp: { current: () => Promise.resolve() },
    };
  });
}
