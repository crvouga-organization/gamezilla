import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import { letTimePass } from '@product/test-world-harness/actions';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

export async function runScheduledSweep(s: ProductHarness): Promise<void> {
  await drainAndNotifyOutbox({
    db: s.harness.serverSql.sqlClient,
    clock: s.harness.clock,
    createId: s.session.ports.createId,
    pubsub: s.harness.server.events,
    objectStore: s.harness.server.blob,
    consumerRegistry: s.harness.outboxConsumers(),
  });
  await s.session.waitForIdle();
}

export const passMultiplayerTime = scenarioAction({
  name: 'passMultiplayerTime',
  act: async (s, ms: number) => {
    await s.session.advanceTime(ms);
    await s.session.waitForIdle();
    await runScheduledSweep(s);
  },
});

export const passMultiplayerDays = scenarioAction({
  name: 'passMultiplayerDays',
  act: async (s, ms: number) => {
    await Promise.resolve(letTimePass.act(s, ms));
    await s.session.waitForIdle();
    await runScheduledSweep(s);
  },
});
