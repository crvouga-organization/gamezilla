import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { defineSubServer } from '@product/app-module-shared/server';
import { SYNTHETIC_POPULATION_TOPIC } from '@product/synthetic-population-shared/synthetic-population-topic';
import { syntheticPopulationExecutors } from './population-executors';
import { SYNTHETIC_POPULATION_RUNNERS } from './population-query-runners';

const OBSERVATION_PERMISSIONS = [
  PERMISSION.syntheticPopulationView,
  PERMISSION.syntheticPopulationInspect,
];

export const SYNTHETIC_POPULATION_ADMIN_SERVER = defineSubServer({
  name: 'population-administration',
  pubsubTopics: async (ctx) =>
    (
      await decideGrantsOnServer(ctx.db, {
        actor: ctx,
        keys: OBSERVATION_PERMISSIONS,
        nowMs: ctx.nowMs,
      })
    ).length > 0
      ? [SYNTHETIC_POPULATION_TOPIC]
      : [],
  queryRunners: SYNTHETIC_POPULATION_RUNNERS,
  mutationExecutors: syntheticPopulationExecutors(),
});
