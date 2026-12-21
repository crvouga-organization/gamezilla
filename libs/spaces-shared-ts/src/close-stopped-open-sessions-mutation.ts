import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import * as z from 'zod';

export const closeStoppedOpenSessionsMutation = defineMutation({
  name: 'closeStoppedOpenSessions',
  sealsAtWrite: true,
  args: z.object({}),
  async run({ tx, env }) {
    await finishWriteWave(
      tx,
      tx.run(sql`
      UPDATE spaces_open_sessions
      SET deleted_at = ${env.now().toISOString()}
      WHERE device_id = ${env.deviceId}
        AND deleted_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM spaces s
          WHERE s.id = spaces_open_sessions.space_id
            AND (s.stopped_at IS NOT NULL OR s.ended_at IS NOT NULL)
        )
    `)
    );
  },
});

export const closeEndedOpenSessionsMutation = defineMutation({
  name: 'closeEndedOpenSessions',
  startedByApp: true,
  sealsAtWrite: true,
  args: closeStoppedOpenSessionsMutation.args,
  run: closeStoppedOpenSessionsMutation.run,
});
