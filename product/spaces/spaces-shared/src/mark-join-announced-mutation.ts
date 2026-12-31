import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import { spaceOpenSessionEntityId } from '@product/space-membership-shared/participation-ids';
import { spaceIdArgs } from './space-mutation-helpers';
export const markSpaceJoinAnnouncedMutation = defineMutation({
  name: 'markSpaceJoinAnnounced',
  concerns: 'owner',
  startedByApp: true,
  sealsAtWrite: true,
  args: spaceIdArgs,
  prefetchTopics: (_args, auth) => [
    { table: 'spaces_open_sessions', row: { device_id: auth.deviceId } },
  ],
  async run({ tx, env }, { spaceId }) {
    await finishWriteWave(
      tx,
      tx.run(sql`
        UPDATE spaces_open_sessions
        SET join_announced = ${true}
        WHERE id = ${spaceOpenSessionEntityId(env.deviceId, spaceId)}
          AND join_announced = ${false}
          AND deleted_at IS NULL
      `)
    );
  },
});
