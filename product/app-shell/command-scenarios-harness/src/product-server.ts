import '@product/app-root-server/install-native-als';
import { createHash } from 'node:crypto';
import { assert } from '@platform/assert-shared/singleton';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import {
  retryingConflicts,
  timerBackoff,
} from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withoutCryptoThreads } from '@platform/storage-and-pubsub-scenarios-harness/crypto-without-threads';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createServer } from '@product/app-root-server/create-server';
import { runScheduledOutboxRound } from '@product/app-root-server/scheduled-outbox-round';
import { createServerHosts } from '@product/app-root-server/server-hosts';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { APP } from '@product/app-shell-shared/app-subs';
import { PUBLIC_QUESTIONS } from '@product/app-shell-shared/public-questions';
import type { Answer } from '@product/command-contents-harness/phones';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import type {
  FileStore,
  Files,
  Payments,
  RoomService,
  Rooms,
} from './surroundings';
import { fileStoreOver, roomServiceOver } from './surroundings';

type ServerEnv = Parameters<typeof createServer>[0];
type Ports = Pick<Session['ports'], 'clock' | 'timers' | 'createId' | 'random'>;
type Surroundings = {
  readonly open: ServerEnv['openSqlClient'];
  readonly rooms: RoomService;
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

type Product = {
  readonly serve: (request: Request) => Promise<Answer>;
  readonly round: () => Promise<readonly string[]>;
};

const ORIGIN = 'https://api.example.test';
export const AUTH_SECRET = 'only-for-scenarios-'.repeat(3);

const NOBODY_LISTENS: NonNullable<ServerEnv['events']> = {
  publish: () => Promise.resolve(),
  subscribe: () => () => undefined,
  status: () => 'connected',
  onStatus: () => () => undefined,
  close: () => undefined,
};

function environmentOf(
  { clock, timers, createId, random }: Ports,
  { open, files, payments, moderators }: Surroundings
): ServerEnv {
  return {
    clock,
    timers,
    createId,
    random,
    seed: 1n,
    openSqlClient: open,
    events: NOBODY_LISTENS,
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

type Server = Awaited<ReturnType<typeof createServer>>;

function serveWith(server: Server): Product['serve'] {
  return async (request) => {
    const followUps: Promise<unknown>[] = [];
    const response = await server.fetch(
      request,
      {},
      {
        waitUntil: (work: Promise<unknown>) => {
          followUps.push(work);
        },
        passThroughOnException: () => undefined,
        props: {},
      }
    );
    const text = await response.text();
    const outcomes = await Promise.allSettled(followUps);
    return { status: response.status, text, failures: failuresIn(outcomes) };
  };
}

async function openProduct(
  ports: Ports,
  surroundings: Surroundings
): Promise<Product> {
  const { open, rooms, files, payments } = surroundings;
  const hosts = createServerHosts();
  const servers = composeSubServers(
    appSubServers({
      billing: payments,
      rooms,
      externalReads: hosts.externalReads.current,
    })
  );
  const server = await createServer(environmentOf(ports, surroundings), {
    app: APP,
    servers,
    rooms,
    hosts,
    publicQuestions: PUBLIC_QUESTIONS,
  });
  const { clock, createId } = ports;
  return {
    serve: serveWith(server),
    round: async () => {
      const state = { isOver: false };
      const db = await open();
      const [outcome] = await Promise.allSettled([
        runScheduledOutboxRound({
          db,
          clock,
          createId,
          objectStore: files,
          consumerRegistry: servers.outboxConsumers,
          topicMap: APP.topicMap,
          hosts,
          shouldYield: () => state.isOver,
          pause: () => {
            state.isOver = true;
            return Promise.resolve();
          },
        }),
      ]);
      return failuresIn([outcome]);
    },
  };
}

export type Storage = {
  readonly connect: () => SqlClient | Promise<SqlClient>;
  readonly retrying?: () => void;
  readonly rooms: Rooms;
  readonly files: Files;
};

export type Service = {
  readonly ask: (request: Request) => Promise<Answer>;
  readonly background: () => Promise<readonly string[]>;
  readonly on: <T>(storage: Storage, work: () => Promise<T>) => Promise<T>;
};

const MOST_TURNS = 12;
const LONGEST_WAIT_MS = 10 * 60_000;

export async function inVirtualTime<T>(
  { scheduler }: Session,
  work: () => Promise<T>
): Promise<T> {
  return withoutCryptoThreads(async () => {
    const state = { over: false };
    const settled = Promise.allSettled([work()]).then(([outcome]) => {
      state.over = true;
      return outcome;
    });
    const settles = async (): Promise<boolean> => {
      for (let turn = 0; turn < MOST_TURNS && !state.over; turn += 1)
        await waitQuiescence();
      return state.over;
    };
    const inTime =
      (await settles()) ||
      (await scheduler.underlying.runUntil(settles, {
        maxVirtualMs: LONGEST_WAIT_MS,
      }));
    assert.ok(inTime, 'the server never finishes this work');
    const outcome = await settled;
    if (outcome.status === 'rejected') throw outcome.reason;
    return outcome.value;
  });
}

export async function openService(
  session: Session,
  usual: Storage,
  {
    payments,
    moderators,
  }: { readonly payments: Payments; readonly moderators: readonly string[] }
): Promise<Service> {
  const { timers, random } = session.ports;
  const chosen = { storage: usual };
  const backoff = timerBackoff({ setTimeout: timers.setTimeout, random });
  const product = await openProduct(session.ports, {
    open: async () => {
      const { connect, retrying } = chosen.storage;
      return retryingConflicts(await connect(), {
        random,
        wait: (ms) => {
          retrying?.();
          return backoff.wait(ms);
        },
      });
    },
    rooms: roomServiceOver(() => chosen.storage.rooms),
    files: fileStoreOver(() => chosen.storage.files),
    payments,
    moderators,
  });
  return {
    ask: (request) => product.serve(request),
    background: () => product.round(),
    on: async (storage, work) => {
      const before = chosen.storage;
      chosen.storage = storage;
      try {
        return await work();
      } finally {
        chosen.storage = before;
      }
    },
  };
}

const PROTOCOL = '4';

export type Envelope = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly clientId: string;
  readonly seq: number;
  readonly createdAt: string;
  readonly originTraceparent: null;
};

type Sender = { readonly id: string; readonly token: string | null };

export const tokenOf = (person: string, session: number): string =>
  `session-${String(session)}-of-${person}-0123456789`;

function headersOf({ id, token }: Sender): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-anon-id': id,
    'x-sync-protocol': PROTOCOL,
    ...(token === null ? {} : { authorization: `Bearer ${token}` }),
  };
}

export function post(path: string, sender: Sender, body: JsonValue): Request {
  return new Request(`${ORIGIN}/api${path}`, {
    method: 'POST',
    headers: headersOf(sender),
    body: JSON.stringify(body),
  });
}

export function saving(
  sender: Sender,
  mutations: readonly Envelope[]
): Request {
  return post('/mutations', sender, { mutations: [...mutations] });
}

function digestsOf(bytes: Uint8Array): {
  readonly part: string;
  readonly whole: string;
} {
  const part = createHash('sha256').update(bytes).digest();
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(BigInt(bytes.byteLength));
  return {
    part: part.toString('hex'),
    whole: createHash('sha256').update(part).update(size).digest('hex'),
  };
}

export function uploadsOf(
  sender: Sender,
  id: string,
  bytes: Uint8Array
): readonly Request[] {
  const { part, whole } = digestsOf(bytes);
  const upload = new Request(`${ORIGIN}/api/blobs/${id}/chunks/0`, {
    method: 'PUT',
    headers: {
      ...headersOf(sender),
      'content-type': 'application/octet-stream',
      'x-blob-size': String(bytes.byteLength),
      'x-blob-content-type': 'text/csv',
      'x-blob-sha256': whole,
      'x-chunk-sha256': part,
    },
    body: bytes.slice(),
  });
  return [upload, post(`/blobs/${id}/complete`, sender, {})];
}
