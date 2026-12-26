import sql from '@platform/sql-shared/sql';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { scenarioSearchActors } from './multiplayer-search-ui';
import { leaveOpponentPool } from './opponent-pool-hold';

export const stopScenarioSearches = scenarioAction({
  name: 'stopScenarioSearches',
  act: async (s) => {
    try {
      await stopShownSearches(s);
    } finally {
      await leaveOpponentPool(s);
    }
  },
});

async function stopShownSearches(s: ProductHarness): Promise<void> {
  for (const actor of scenarioSearchActors(s)) {
    const ui = await actorUi(s, actor);
    if (!(await ui.get('multiplayer-waiting').isVisible())) continue;
    await ui.get(Handles.navBack).tap();
    await pollUntil(
      s,
      async () => {
        if (await ui.get('multiplayer-waiting').isVisible()) return null;
        const db = s.actors.get(actor)?.localSql();
        if (db === null || db === undefined)
          throw new Error('Search cleanup needs the actor database');
        const rows = await db.query(sql<{ pending: number | string }>`
          SELECT COUNT(*) AS pending FROM sync_engine_mutations WHERE deleted_at IS NULL`);
        return Number(rows[0]?.pending) === 0 ? true : null;
      },
      {
        maxMs: 15000,
        description: 'scenario-owned search cancellation acknowledged',
      }
    );
  }
}

export function withOpponentSearchCleanup(run: OpenHarness): OpenHarness {
  let disposed = false;
  return {
    ...run,
    async [Symbol.asyncDispose]() {
      if (disposed) return;
      disposed = true;
      try {
        await run.apply(stopScenarioSearches);
      } finally {
        await run[Symbol.asyncDispose]();
      }
    },
  };
}
