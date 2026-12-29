import '@product/app-root-server/install-native-als';
import { present } from '@platform/assert-shared/present';
import { setDefaultLogLevel } from '@platform/logger-shared/logger';
import { isPlainRecord } from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { DrainOutboxDeps } from '@platform/outbox-shared/drain';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import type { OutboxConsumerDef } from '@platform/outbox-shared/types';
import type { CreateSyncAppDeps } from '@platform/sync-engine-server/create-sync-app';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import type { BackgroundWork } from '@platform/test-runtime-shared/background-work';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Timers } from '@platform/test-runtime-shared/resting-timers';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import {
  drainCommittedMutationOutbox,
  scopeMutationOutbox,
} from '@product/app-root-server/mutation-outbox';
import { requestOutboxRegistry } from '@product/app-root-server/outbox-registry';
import { accountSyncActor } from '@product/auth-shared/auth-context';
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
  readonly stopAfterSaving: (at?: number) => void;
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
  const { id, handler, prepareAndBind, writesNothing } = consumer;
  if (writesNothing === true) return consumer;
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
  readonly faults: FaultRecorder;
  readonly saves: ServerSaves;
  readonly background: BackgroundWork;
  readonly parts: CommandServerParts;
};

type Outgoing = Pick<DrainOutboxDeps, 'clock' | 'createId' | 'registry'> & {
  readonly objectStore: ObjectStoreImplInMemory;
};

const STOP_AFTER_SAVE = {
  action: 'serverStopsAfterSaving',
  phase: 'after-commit',
} as const;

function appFor(
  { travel, saves, background, parts }: Opening,
  { clock, createId, registry, objectStore }: Outgoing,
  stops: ReturnType<typeof createFaultSlot<true>>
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
      if (!stops.pending()) stops.offer('stop', [STOP_AFTER_SAVE]);
      const stop = stops.take();
      if (stop) stop.fire();
      else background.start(travel.turn().then(followOn).catch(forgiveOutage));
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
  const stops = createFaultSlot<true>(opening.faults);
  const app = appFor(opening, outgoing, stops);
  return {
    post: (command) => deliver(app, command),
    rounds: startOutboxRounds({
      deps: { ...outgoing, db: saves.db },
      timers,
      background,
    }),
    stopAfterSaving: (at) => stops.expect(true, STOP_AFTER_SAVE, at),
    willStop: () => stops.pending() !== null,
    calm: stops.calm,
  };
}
