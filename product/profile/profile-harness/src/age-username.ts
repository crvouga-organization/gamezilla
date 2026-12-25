import sql from '@platform/sql-shared/sql';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  actorLocalSql,
  deviceMemberIdOf,
} from '@product/test-world-harness/identity';

export const ageUsername = scenarioAction({
  name: 'ageUsername',
  act: async (s, actor: string) => {
    await s.session.waitForIdle();
    const id = await deviceMemberIdOf(s, actor);
    const local = actorLocalSql(s, actor);
    if (!local) return;
    if (!id) throw new Error('Expected an in-process profile');
    const update = sql`UPDATE profile SET username_changed_at = '2000-01-01T00:00:00.000Z'
      WHERE id = ${id} AND username_changed_at IS NOT NULL`;
    await s.harness.serverSql.sqlClient.run(update);
    await local.run(update);
  },
});
