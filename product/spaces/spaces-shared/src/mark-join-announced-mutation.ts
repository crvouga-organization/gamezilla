import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import { spaceOpenSessionEntityId } from './participation-ids';
import { spaceIdArgs } from './space-mutation-helpers';
export const markSpaceJoinAnnouncedMutation = defineMutation({
  name: 'markSpaceJoinAnnounced',
  startedByApp: true,
  sealsAtWrite: true,
  args: spaceIdArgs,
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
