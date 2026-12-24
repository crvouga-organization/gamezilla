import { OBSERVATORY_TOPIC } from '@product/observatory-shared/live-session';
import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { defineSubServer, type SubServer } from '@product/app-module-shared/server';
import { liveSessionRunner } from './live-session-runner';
import { onlineNowRunner } from './online-now-runner';
import type { SyntheticPopulationPortFactory } from './ports';
import { watchLiveSessionExecutor } from './watch-live-executor';

export function createObservatoryServer(
  population: SyntheticPopulationPortFactory
): SubServer {
  return defineSubServer({
    name: 'observatory',
    pubsubTopics: async (ctx) =>
      (
        await decideGrantsOnServer(ctx.db, {
          actor: ctx,
          keys: [PERMISSION.observatoryView],
          nowMs: ctx.nowMs,
        })
      ).includes(PERMISSION.observatoryView)
        ? [OBSERVATORY_TOPIC]
        : [],
    queryRunners: [onlineNowRunner(population), liveSessionRunner(population)],
    mutationExecutors: [watchLiveSessionExecutor(population)],
  });
}
