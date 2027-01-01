import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import sql from '@platform/sql-shared/sql';
import { exportPreparationConsumer } from '@product/account-privacy-server/privacy-consumers';
import { prepareExport } from '@product/account-privacy-shared/messages';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import {
  requireVirtualTime,
  sleepThroughTime,
} from '@product/test-world-harness/actions';
import {
  ensureActor,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { signedInAccountOf as readAccount } from '@product/test-world-harness/identity';
import { partitioned } from '@product/test-world-harness/observations';
import { openPrivacy } from './privacy-actions';

type ExportContribution = Parameters<
  typeof exportPreparationConsumer
>[0][number];

const failingExportContribution: ExportContribution = {
  name: 'export-fault',
  tables: [],
  snapshot: async () => {
    throw new Error('Export preparation unavailable');
  },
  withdrawalStatus: 'immediate',
  withdraw: async () => undefined,
  erase: async () => undefined,
};

function privacyConsumerRegistry(
  s: Parameters<typeof readAccount>[0],
  prepareExports: boolean,
  failExport: boolean
): OutboxConsumerRegistry {
  const consumerRegistry = new OutboxConsumerRegistry();
  const skipPrepare = !prepareExports || failExport;
  for (const consumer of s.harness.outboxConsumers().all()) {
    if (skipPrepare && consumer.id === 'profile-prepare-export') continue;
    consumerRegistry.register(consumer);
  }
  if (
    prepareExports &&
    consumerRegistry.get('profile-prepare-export') === undefined
  ) {
    const contributions = failExport
      ? [...s.harness.composition.app.accountPrivacy, failingExportContribution]
      : s.harness.composition.app.accountPrivacy;
    consumerRegistry.register(
      exportPreparationConsumer(contributions, s.harness.roomNode.services)
    );
  }
  return consumerRegistry;
}

async function drainPrivacyJobs(
  s: Parameters<typeof readAccount>[0],
  options: {
    readonly prepareExports?: boolean;
    readonly eventIds?: readonly string[];
    readonly failExport?: boolean;
  }
) {
  const consumerRegistry = privacyConsumerRegistry(
    s,
    options.prepareExports ?? true,
    options.failExport ?? false
  );
  await drainAndNotifyOutbox({
    db: s.harness.serverSql.sqlClient,
    clock: s.harness.clock,
    createId: s.session.ports.createId,
    pubsub: s.harness.server.events,
    objectStore: s.harness.server.blob,
    consumerRegistry,
    ...(options.eventIds === undefined ? {} : { eventIds: options.eventIds }),
  });
  for (const actor of s.actors.keys()) {
    if (partitioned(s).some((pair) => pair.split('|').includes(actor)))
      continue;
    const env = await s.harness.client(actor);
    await env.createAuthClient(env.server).session.refresh();
  }
}

export const runPrivacyJobs = scenarioAction({
  name: 'runPrivacyJobs',
  act: async (
    s,
    prepareExports: boolean = true,
    eventIds?: readonly string[]
  ) => {
    await drainPrivacyJobs(s, {
      prepareExports,
      ...(eventIds === undefined ? {} : { eventIds }),
    });
  },
});

export const proofAges = scenarioAction({
  name: 'proofAges',
  act: async (s, ms: number) => {
    requireVirtualTime(s);
    await s.session.advanceTime(ms);
  },
});

export const privacyTimePasses = scenarioAction({
  name: 'privacyTimePasses',
  act: async (s, ms: number, prepareExports: boolean = true) => {
    requireVirtualTime(s);
    await s.session.waitForIdle();
    await sleepThroughTime(s, Math.max(0, ms - 2_000));
    await s.session.advanceTime(Math.min(ms, 2_000));
    await Promise.resolve(runPrivacyJobs.act(s, prepareExports));
  },
});

export const completeExport = scenarioAction({
  name: 'completeExport',
  act: async (s, actor: string, fail: boolean = false) => {
    const accountId = await readAccount(s, actor);
    const events = await s.harness.serverSql.sqlClient.query(
      sql<{
        id: string;
        payload: unknown;
      }>`SELECT id, payload FROM outbox_events WHERE type = ${prepareExport.type} AND deleted_at IS NULL`
    );
    const eventIds = events
      .filter((event) => {
        const payload =
          typeof event.payload === 'string'
            ? JSON.parse(event.payload)
            : event.payload;
        return (
          payload !== null &&
          typeof payload === 'object' &&
          'accountId' in payload &&
          payload.accountId === accountId
        );
      })
      .map((event) => event.id);
    await s.session.advanceTime(1_001);
    await drainPrivacyJobs(s, {
      prepareExports: true,
      eventIds,
      failExport: fail,
    });
    await s.session.waitForIdle();
    await Promise.resolve(openPrivacy.act(s, actor, 'export'));
  },
});

export const openExportAddress = scenarioAction({
  name: 'openExportAddress',
  act: async (s, actor: string, ownerId: string) => {
    await ensureActor(s, actor);
    const handle = s.actors.get(actor);
    if (handle === undefined) throw new Error('Export actor missing');
    await handle.openLink(
      `/profile/privacy/export/${encodeURIComponent(ownerId)}`
    );
    await s.session.waitForIdle();
  },
});
