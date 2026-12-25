import '@libs/app-root-server-ts/install-native-als';
import {
  drainCommittedMutationOutbox,
  scopeMutationOutbox,
} from '@libs/app-root-server-ts/mutation-outbox';
import { requestOutboxRegistry } from '@libs/app-root-server-ts/outbox-registry';
import { accountSyncActor } from '@libs/auth-shared-ts/auth-context';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { BackgroundWork } from '@pkgs/harness-root-shared-ts/background-work';
import type { Timers } from '@pkgs/harness-root-shared-ts/resting-timers';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { setDefaultLogLevel } from '@pkgs/logger-shared-ts/logger';
import { isPlainRecord } from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { DrainOutboxDeps } from '@pkgs/outbox-shared-ts/drain';
import { withRememberedOutboxEvents } from '@pkgs/outbox-shared-ts/remembered-events';
import type { OutboxConsumerDef } from '@pkgs/outbox-shared-ts/types';
import type { CreateSyncAppDeps } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import { forgiveOutage } from './outage';
import type { OutboxRounds } from './outbox-rounds';
import { startOutboxRounds } from './outbox-rounds';
import type { ServerSaves } from './server-saves';
import type { Travel } from './travel';

export type Command = {
  readonly id: string;
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly person: string;
  readonly device: string;
  readonly seq: number;
  readonly atMs: number;
};

export type Reply =
  | { readonly kind: 'applied' }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly message: string;
    }
  | { readonly kind: 'failed'; readonly error: string };

export type Consumer = OutboxConsumerDef;

export type CommandServerParts = Pick<
  CreateSyncAppDeps,
  'mutations' | 'authorizeMutation' | 'turnGames' | 'rooms'
> & { readonly consumers: readonly Consumer[] };

type SyncApp = ReturnType<typeof createSyncApp>;

export type CommandServer = {
  readonly post: (command: Command) => Promise<Reply>;
  readonly rounds: OutboxRounds;
  readonly stopAfterSaving: () => void;
  readonly willStop: () => boolean;
  readonly calm: () => void;
};

setDefaultLogLevel('silent');

const PERSON_HEADER = 'x-person';
const DEVICE_HEADER = 'x-device';

function headerOf(request: Request, name: string): string {
  return present(request.headers.get(name), `the header ${name}`);
}

export function registryOf(
  consumers: readonly Consumer[]
): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  registry.registerAll(consumers);
  return registry;
}

export function consumersFrom(
  register: (registry: OutboxConsumerRegistry) => void
): readonly Consumer[] {
  const registry = new OutboxConsumerRegistry();
  register(registry);
  return registry.all();
}

function announced(consumer: Consumer, saves: ServerSaves): Consumer {
  const { id, handler, prepareAndBind } = consumer;
  return {
    ...consumer,
    ...(prepareAndBind === undefined
      ? {}
      : {
          prepareAndBind: async (ctx, payload) => {
            const bound = await prepareAndBind(ctx, payload);
            return (txCtx) => {
              saves.madeBy({
                kind: 'delivery',
                consumer: id,
                event: txCtx.eventId ?? '',
              });
              return bound(txCtx);
            };
          },
        }),
    handler: (ctx, payload) => {
      saves.madeBy({
        kind: 'delivery',
        consumer: id,
        event: ctx.eventId ?? '',
      });
      return handler(ctx, payload);
    },
  };
}

function requestFor(command: Command): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [PERSON_HEADER]: command.person,
      [DEVICE_HEADER]: command.device,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: command.id,
          name: command.name,
          args: JSON.stringify(command.args),
          clientId: command.device,
          seq: command.seq,
          createdAt: new Date(command.atMs).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  };
}

function replyOf(verdict: unknown): Reply {
  if (!isPlainRecord(verdict)) return { kind: 'failed', error: 'no verdict' };
  if (verdict['status'] === 'applied') return { kind: 'applied' };
  return {
    kind: 'refused',
    code: String(verdict['code']),
    message: String(verdict['message']),
  };
}

function repliesIn(body: unknown): readonly unknown[] {
  const verdicts = isPlainRecord(body) ? body['verdicts'] : null;
  return Array.isArray(verdicts) ? verdicts : [];
}

type Opening = {
  readonly session: Session;
  readonly timers: Timers;
  readonly travel: Travel;
  readonly saves: ServerSaves;
  readonly background: BackgroundWork;
  readonly parts: CommandServerParts;
};

type Outgoing = Pick<DrainOutboxDeps, 'clock' | 'createId' | 'registry'> & {
  readonly objectStore: ObjectStoreImplInMemory;
};

function appFor(
  { travel, saves, background, parts }: Opening,
  { clock, createId, registry, objectStore }: Outgoing,
  state: { stops: boolean }
): SyncApp {
  const { consumers: _consumers, ...served } = parts;
  const own = requestOutboxRegistry(registry);
  const app = createSyncApp({
    ...served,
    resolveAuth: async (request) =>
      accountSyncActor({
        accountId: headerOf(request, PERSON_HEADER),
        deviceId: headerOf(request, DEVICE_HEADER),
      }),
    getSql: () => saves.db,
    queries: {},
    now: clock.now,
    createId,
    wrapMutationTx: (input) => {
      saves.madeBy({ kind: 'command', id: input.mutationId });
      return scopeMutationOutbox(input, registry);
    },
    onCommittedMutations: (batch) =>
      drainCommittedMutationOutbox({
        batch,
        clock,
        createId,
        consumerRegistry: own,
        objectStore,
      }),
    settleCommitted: async (followOn) => {
      const { stops } = state;
      state.stops = false;
      if (!stops)
        background.start(travel.turn().then(followOn).catch(forgiveOutage));
    },
  });
  app.onError((error) => new Response(String(error), { status: 503 }));
  return app;
}

async function deliver(app: SyncApp, command: Command): Promise<Reply> {
  const response = await withRememberedOutboxEvents(async () =>
    app.request('http://commands/mutations', requestFor(command))
  );
  if (response.status !== 200)
    return { kind: 'failed', error: await response.text() };
  return replyOf(repliesIn(await response.json())[0]);
}

export function openCommandServer(opening: Opening): CommandServer {
  const { session, timers, saves, background, parts } = opening;
  const { clock, createId } = session.ports;
  const outgoing: Outgoing = {
    clock,
    createId,
    registry: registryOf(
      parts.consumers.map((consumer) => announced(consumer, saves))
    ),
    objectStore: new ObjectStoreImplInMemory(),
  };
  const state = { stops: false };
  const app = appFor(opening, outgoing, state);
  return {
    post: (command) => deliver(app, command),
    rounds: startOutboxRounds({
      deps: { ...outgoing, db: saves.db },
      timers,
      background,
    }),
    stopAfterSaving: () => {
      state.stops = true;
    },
    willStop: () => state.stops,
    calm: () => {
      state.stops = false;
    },
  };
}
