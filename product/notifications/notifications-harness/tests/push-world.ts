import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql, { Sql } from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  createPushConsumer,
  type PushDelivery,
} from '@product/notifications-push-server/push-consumer';
import { createPushSetupRunner } from '@product/notifications-push-server/push-setup-runner';
import type { PushAddress } from '@product/notifications-push-shared/push-address';
import {
  setPushQuietHours,
  turnOffPush,
  turnOnPush,
} from '@product/notifications-push-shared/push-mutations';
import type { PushSetupValue } from '@product/notifications-push-shared/push-setup-query';
import { Notifications } from '@product/notifications-server/notifications-service';
import {
  markNotificationRead,
  setTurnMuted,
} from '@product/notifications-shared/notification-mutations';
import type { PublishNotificationInput } from '@product/notifications-shared/publish-types';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { type Flavour, openTables, type TestDb } from './push-test-db';

export const MINUTE_MS = 60_000;

const TURN: Omit<PublishNotificationInput, 'userId'> = {
  source: { namespace: 'games', type: 'turn', id: 'game-1' },
  category: 'action_required',
  presentation: {
    title: "It's your turn in your daily game against @avery",
    deepLink: { path: '/chess/multiplayer' },
  },
  actions: [],
};

type Sender = PushDelivery['sender'];
type Push = Parameters<Sender['send']>[0];
type BrowserAddress = Omit<PushAddress, 'serverKey'>;

export function browserAddress(
  name: string,
  service = 'https://fcm.googleapis.com/fcm/send'
): BrowserAddress {
  return {
    endpoint: `${service}/${name}`,
    messageKey: 'K'.repeat(87),
    messageSecret: 'S'.repeat(22),
  };
}

function openPushService() {
  const received: Push[] = [];
  let requests = 0;
  const answers: ('gone' | 'failed')[] = [];
  let serverKey = 'A'.repeat(87);
  const sender: Sender = {
    serverKey: async () => serverKey,
    send: async (push) => {
      requests += 1;
      const answer = answers.shift();
      if (answer === 'failed') throw new Error('the push service is down');
      if (answer === 'gone') return 'gone';
      received.push(push);
      return 'sent';
    },
  };
  return {
    sender,
    requests: () => requests,
    answerNext: (...next: readonly ('gone' | 'failed')[]) => {
      answers.push(...next);
    },
    changeServerKey: () => {
      serverKey = 'B'.repeat(87);
    },
    takeReceived: () =>
      received
        .splice(0)
        .map(({ to, text, ...push }) => ({
          ...push,
          browser: to.endpoint.split('/').at(-1) ?? '',
          message: JSON.parse(text),
        }))
        .sort((a, b) => a.browser.localeCompare(b.browser)),
  };
}

type Base = {
  readonly db: TestDb;
  readonly clock: ReturnType<typeof createHarnessClock>['clock'];
  readonly createId: () => string;
};

function openDevice(
  { db, clock, createId }: Base,
  sender: Sender,
  owner: { readonly person: string; readonly device: string }
) {
  const setup = createPushSetupRunner(sender);
  const env: MutationEnv = {
    actorId: owner.person,
    deviceId: owner.device,
    accountId: owner.person,
    isAnon: false,
    now: () => new Date(clock.now()),
    serverNow: () => new Date(clock.now()),
    createId,
  };
  const ctx = { tx: wrapMutationDb(db, env).tx, env };
  return {
    ctx,
    setup: async (): Promise<PushSetupValue> => {
      const answer = await setup.run(
        {
          db: {
            query: (query) =>
              db.query(Sql.retype<Record<string, unknown>>(query)),
          },
          env,
        },
        {}
      );
      if (!('serverKey' in answer)) throw new Error('expected an answer');
      return answer;
    },
    turnOn: async (
      address: BrowserAddress = browserAddress(owner.device),
      renewal = false
    ) => {
      const serverKey = await sender.serverKey();
      await db.transaction((tx) =>
        turnOnPush.run(
          { tx: wrapMutationDb(tx, env).tx, env },
          { ...address, serverKey, renewal }
        )
      );
    },
    quiet: (zone: string | null) => setPushQuietHours.run(ctx, { zone }),
    mute: (notificationId: string, muted: boolean) =>
      setTurnMuted.run(ctx, { notificationId, muted }),
    see: (notificationId: string, raisedAt: string) =>
      markNotificationRead.run(ctx, { notificationId, raisedAt }),
    turnOff: (everywhere = false) =>
      db.transaction((tx) =>
        turnOffPush.run({ tx: wrapMutationDb(tx, env).tx, env }, { everywhere })
      ),
  };
}

function openInbox({ db, clock, createId }: Base) {
  const inbox = new Notifications({ tx: db, clock, createId });
  return {
    raise: (
      person: string,
      changed: Partial<Omit<PublishNotificationInput, 'userId'>> = {}
    ) => inbox.send({ ...TURN, ...changed, userId: person }),
  };
}

function registryOf(push: PushDelivery | null): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  registry.register(createPushConsumer(push));
  return registry;
}

async function openPushWorld(flavour: Flavour) {
  let ids = 0;
  const { clock } = createHarnessClock({
    startMs: Date.UTC(2026, 11, 28, 9, 30, 0, 123),
  });
  const db = await openTables(flavour, [
    ...NOTIFICATIONS_TABLES,
    ...AUTH_TABLES,
    ...OUTBOX_TABLES,
  ]);
  const base: Base = { db, clock, createId: () => `id-${++ids}` };
  const { sender, takeReceived, answerNext, changeServerKey, requests } =
    openPushService();
  const switchedOn = registryOf({
    sender,
    moderation: shippedModerationRules().current,
  });
  const switchedOff = registryOf(null);
  const deliver = async (afterMs: number, registry: OutboxConsumerRegistry) => {
    clock.advance(afterMs);
    const { notifyUserIds } = await drainOutbox({ ...base, registry });
    return { pushes: takeReceived(), refreshed: [...notifyUserIds] };
  };
  const signIn = (person: string, device: string) => {
    const now = new Date(clock.now()).toISOString();
    return db.run(sql`
      INSERT INTO auth_devices (id, user_id, created_at, updated_at)
      VALUES (${device}, ${person}, ${now}, ${now})
      ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id`);
  };
  return {
    ...openInbox(base),
    clock,
    db,
    signIn,
    requests,
    answerNext,
    changeServerKey,
    on: async (person: string, device: string) => {
      await signIn(person, device);
      return openDevice(base, sender, { person, device });
    },
    deliver: (afterMs = 0) => deliver(afterMs, switchedOn),
    deliverSwitchedOff: (afterMs = 0) => deliver(afterMs, switchedOff),
  };
}

export type PushWorld = Awaited<ReturnType<typeof openPushWorld>>;

export type Delivery = Awaited<ReturnType<PushWorld['deliver']>>;

export const reached = ({ pushes }: Delivery): readonly string[] =>
  pushes.map((push) => push.browser);

export async function inPushWorld(
  run: (world: PushWorld) => Promise<void>,
  flavour: Flavour = 'sqlite'
): Promise<void> {
  const world = await openPushWorld(flavour);
  try {
    await run(world);
  } finally {
    await world.db.disconnect();
  }
}
