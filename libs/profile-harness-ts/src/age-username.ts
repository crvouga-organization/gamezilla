import { scenarioAction } from '@libs/harness-ts/actor-ui';
import { actorLocalSql, deviceMemberIdOf } from '@libs/harness-ts/identity';
import sql from '@pkgs/sql-root-shared-ts/sql';

// Age the fixture on both sides without running a day of heartbeat timers.
export const ageUsername = scenarioAction({
  name: 'ageUsername',
  act: async (s, actor: string) => {
    await s.session.waitForIdle();
    const id = await deviceMemberIdOf(s, actor);
    const local = actorLocalSql(s, actor);
    if (!local) return; // Live devices use their actual cooldown.
    if (!id) throw new Error('Expected an in-process profile');
    const update = sql`UPDATE profile SET username_changed_at = '2000-01-01T00:00:00.000Z'
      WHERE id = ${id} AND username_changed_at IS NOT NULL`;
    await s.harness.serverSql.sqlClient.run(update);
    await local.run(update);
  },
});
