import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { harnessClockBehind } from '@product/test-world-harness/harness-server-env';
import { runScopedCreateId } from '@product/test-world-harness/run-scope';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import { createSyntheticPopulationClient } from '@product/synthetic-population-client/sub-client';
import { SYNTHETIC_POPULATION_ADMIN_SERVER } from '@product/synthetic-population-server/admin-server';
import { syntheticPopulationSignInMail } from '@product/synthetic-population-server/sign-in-inbox';
import { SYNTHETIC_POPULATION_SERVER } from '@product/synthetic-population-server/sub-server';
import { SYNTHETIC_POPULATION_SUB } from '@product/synthetic-population-shared/sub';
import { present } from '@platform/assert-shared/present';
import { retireEarlierPopulation } from './population-baseline';
import { workerNow } from './worker-clock';

export const SYNTHETIC_POPULATION_HARNESS_SLICE: HarnessSlice = {
  name: 'synthetic-population',
  sub: SYNTHETIC_POPULATION_SUB,
  client: createSyntheticPopulationClient({
    loadGames: async () => HARNESS_GAMES.map((game) => game.client),
  }),
  server: () => ({
    ...SYNTHETIC_POPULATION_SERVER,
    subs: [SYNTHETIC_POPULATION_ADMIN_SERVER],
    routes: (ctx) =>
      present(
        SYNTHETIC_POPULATION_SERVER.routes,
        'SYNTHETIC_POPULATION_SERVER.routes'
      )({
        ...ctx,
        clock: { now: () => workerNow(harnessClockBehind(ctx.clock)) },
      }),
  }),
  beforeScenario: (s) =>
    retireEarlierPopulation(s.harness.serverSql.sqlClient, {
      clock: s.harness.clock,
      createId: runScopedCreateId(s),
      notify: async () => undefined,
    }),
  emailLinks: (env) =>
    syntheticPopulationSignInMail({
      getDb: env.getSql,
      ports: { clock: env.clock, createId: env.createId },
    }),
};
