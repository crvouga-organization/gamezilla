import '@product/app-root-server/install-native-als';
import { AsyncLocalStorage } from 'node:async_hooks';
import { assert } from '@platform/assert-shared/singleton';
import type { LiveHub } from '@platform/device-model-harness/live-hub';
import { createHubPublisher } from '@platform/pubsub-websocket-server/hub-publisher';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import {
  retryingConflicts,
  timerBackoff,
} from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createServer } from '@product/app-root-server/create-server';
import { runRoundOver } from '@product/app-root-server/scheduled-outbox-round';
import { createServerHosts } from '@product/app-root-server/server-hosts';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import type { APP } from '@product/app-shell-shared/app-subs';
import { PUBLIC_QUESTIONS } from '@product/app-shell-shared/public-questions';
import type { Answer } from '@product/command-contents-harness/phones';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ORIGIN } from './requests';
import type { Rooms } from './rooms';
import { roomServiceOver, roomsBehind } from './rooms';
import type { FileStore, Files, Payments } from './surroundings';
import { fileStoreOver } from './surroundings';

type ServerEnv = Parameters<typeof createServer>[0];
type Ports = Pick<Session['ports'], 'clock' | 'timers' | 'createId' | 'random'>;
type Surroundings = {
  readonly app: typeof APP;
  readonly open: ServerEnv['openSqlClient'];
  readonly hub: () => LiveHub;
  readonly rooms: () => Rooms;
  readonly files: FileStore;
  readonly payments: Payments;
  readonly moderators: readonly string[];
};

export type Verdict = {
  readonly status: string;
  readonly code: string | null;
  readonly message: string | null;
};

export type Verdicts = ReadonlyMap<string, Verdict>;

export const toldAs = (verdict: Verdict | null, { status }: Answer): string =>
  verdict === null
    ? `HTTP ${String(status)}`
    : [verdict.status, verdict.code, verdict.message]
        .filter((part) => part !== null)
        .join(' ');

export const APPLIED = 'applied';

function textIn(value: object, key: string): string | null {
  const found: unknown = Reflect.get(value, key);
  return typeof found === 'string' ? found : null;
}

function verdictFrom(value: unknown): readonly (readonly [string, Verdict])[] {
  if (typeof value !== 'object' || value === null) return [];
  const verdict = {
    status: textIn(value, 'status') ?? '',
    code: textIn(value, 'code'),
    message: textIn(value, 'message'),
  };
  return [[textIn(value, 'mutationId') ?? '', verdict]];
}

export function verdictsIn({ status, text }: Answer): Verdicts {
  if (status !== 200) return new Map();
  const answer: unknown = JSON.parse(text);
  const listed: unknown =
    typeof answer === 'object' && answer !== null && 'verdicts' in answer
      ? answer.verdicts
      : [];
  assert.ok(Array.isArray(listed), 'the server answers with verdicts');
  const verdicts: readonly unknown[] = listed;
  return new Map(verdicts.flatMap(verdictFrom));
}

export type Served = Pick<Answer, 'status' | 'text'> & {
  readonly afterwards: Promise<readonly string[]>;
};

type Product = {
  readonly serve: (request: Request) => Promise<Served>;
  readonly round: () => Promise<readonly string[]>;
  readonly routes: readonly string[];
};

export const AUTH_SECRET = 'only-for-scenarios-'.repeat(3);

type Events = NonNullable<ServerEnv['events']>;

const eventsFor = (hub: () => LiveHub): Events =>
  createHubPublisher({
    idFromName: (name) => hub().namespace.idFromName(name),
    get: (id) => hub().namespace.get(id),
  });

function environmentOf(
  { clock, timers, createId, random }: Ports,
  { open, files, payments, moderators }: Surroundings,
  events: Events
): ServerEnv {
  return {
    clock,
    timers,
    createId,
    random,
    seed: 1n,
    openSqlClient: open,
    events,
    kv: null,
    blob: files,
    billing: payments,
    secrets: createRecordSecretStore({
      DATABASE_URL: 'postgresql://database.memory/product',
      API_URL: ORIGIN,
      AUTH_SECRET,
    }),
    auth: APP_AUTH_PROVIDER,
    moderation: shippedModerationRules(),
    protection: 'standard',
    adminAccountIds: moderators,
    serverUrl: ORIGIN,
    skipDatabaseUrlPolicy: true,
    fetch: () => Promise.reject(new Error('no other service is reachable')),
  };
}

function failuresIn(
  outcomes: readonly PromiseSettledResult<unknown>[]
): readonly string[] {
  return outcomes.flatMap((outcome) =>
    outcome.status === 'rejected' ? [String(outcome.reason)] : []
  );
}

async function connectionOfARound(open: Surroundings['open']) {
  const sqlClient = await open();
  return {
    sqlClient,
    ping: async () => {
      await sqlClient.query(sql<{ alive: number }>`SELECT 1 AS alive`);
    },
    close: () => sqlClient.disconnect(),
  };
}

type Server = Awaited<ReturnType<typeof createServer>>;

function serveWith(
  server: Server,
  { hub, rooms }: Pick<Surroundings, 'hub' | 'rooms'>
): Product['serve'] {
  const ROOM = roomsBehind(rooms);
  return async (request) => {
    const followUps: Promise<unknown>[] = [];
    const response = await server.fetch(
      request,
      { PUBSUB_HUB: hub().namespace, ROOM },
      {
        waitUntil: (work: Promise<unknown>) => {
          followUps.push(work);
        },
        passThroughOnException: () => undefined,
        props: {},
      }
    );
    const text = await response.text();
    return {
      status: response.status,
      text,
      afterwards: Promise.allSettled(followUps).then(failuresIn),
    };
  };
}

const ANY_METHOD = 'ALL';

function routesOf({ routes }: Server): readonly string[] {
  const answered = routes.filter(
    ({ method, path }) =>
      method !== ANY_METHOD ||
      (path.endsWith('/*') &&
        !routes.some(
          (other) =>
            other.path !== path && other.path.startsWith(path.slice(0, -1))
        ))
  );
  return [
    ...new Set(answered.map(({ method, path }) => `${method} ${path}`)),
  ].sort();
}

async function openProduct(
  ports: Ports,
  surroundings: Surroundings
): Promise<Product> {
  const { app, open, hub, files, payments } = surroundings;
  const rooms = roomServiceOver(surroundings.rooms);
  const events = eventsFor(hub);
  const hosts = createServerHosts();
  const servers = composeSubServers(
    appSubServers({
      billing: payments,
      rooms,
      externalReads: hosts.externalReads.current,
    })
  );
  const server = await createServer(
    environmentOf(ports, surroundings, events),
    {
      app,
      servers,
      rooms,
      hosts,
      publicQuestions: PUBLIC_QUESTIONS,
    }
  );
  const { clock, createId, random } = ports;
  return {
    routes: routesOf(server),
    serve: serveWith(server, surroundings),
    round: async () => {
      const state = { isOver: false };
      const untilTheFirstPause = async (): Promise<void> => {
        state.isOver = true;
      };
      const [outcome] = await Promise.allSettled([
        runRoundOver(
          {
            open: () => connectionOfARound(open),
            dbScope: createPostgresDbScope('public'),
            now: clock.now,
            backoff: { random, wait: untilTheFirstPause },
          },
          {
            clock,
            createId,
            pubsub: events,
            objectStore: files,
            consumerRegistry: servers.outboxConsumers,
            topicMap: app.topicMap,
            hosts,
            shouldYield: () => state.isOver,
          }
        ),
      ]);
      return failuresIn([outcome]);
    },
  };
}

export type Storage = {
  readonly connect: () => SqlClient | Promise<SqlClient>;
  readonly hub: LiveHub;
  readonly retrying?: () => void;
  readonly rooms: Rooms;
  readonly files: Files;
};

export type Service = {
  readonly routes: readonly string[];
  readonly serve: (request: Request) => Promise<Served>;
  readonly ask: (request: Request) => Promise<Answer>;
  readonly background: () => Promise<readonly string[]>;
  readonly on: <T>(storage: Storage, work: () => Promise<T>) => Promise<T>;
};

type Serving = { readonly server: symbol; readonly storage: Storage };

const serving = new AsyncLocalStorage<Serving>();

export async function openService(
  session: Session,
  usual: Storage,
  {
    app,
    payments,
    moderators,
  }: Pick<Surroundings, 'app' | 'payments' | 'moderators'>
): Promise<Service> {
  const { timers, random } = session.ports;
  const server = Symbol('server');
  const chosen = (): Storage => serving.getStore()?.storage ?? usual;
  const on = <T>(storage: Storage, work: () => Promise<T>): Promise<T> =>
    serving.run({ server, storage }, work);
  const here = <T>(work: () => Promise<T>): Promise<T> => {
    const now = serving.getStore();
    return on(now?.server === server ? now.storage : usual, work);
  };
  const backoff = timerBackoff({ setTimeout: timers.setTimeout, random });
  const product = await openProduct(session.ports, {
    app,
    open: async () => {
      const { connect, retrying } = chosen();
      return retryingConflicts(await connect(), {
        random,
        wait: (ms) => {
          retrying?.();
          return backoff.wait(ms);
        },
      });
    },
    hub: () => chosen().hub,
    rooms: () => chosen().rooms,
    files: fileStoreOver(() => chosen().files),
    payments,
    moderators,
  });
  return {
    routes: product.routes,
    serve: (request) => here(() => product.serve(request)),
    ask: (request) =>
      here(async () => {
        const { status, text, afterwards } = await product.serve(request);
        return { status, text, failures: await afterwards };
      }),
    background: () => here(product.round),
    on,
  };
}
