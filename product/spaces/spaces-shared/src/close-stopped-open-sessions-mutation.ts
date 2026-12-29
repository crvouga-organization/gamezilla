import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import * as z from 'zod';

export const closeStoppedOpenSessionsMutation = defineMutation({
  name: 'closeStoppedOpenSessions',
  concerns: 'owner',
  startedByApp: true,
  sealsAtWrite: true,
  args: z.object({}),
  async run({ tx, env }) {
    const nowIso = env.now().toISOString();
    if (env.serverNow === undefined && env.coalescedLocalWrite === true) {
      const rows = await tx.query<{ readonly id: string }>(sql`
        SELECT id FROM spaces_open_sessions
        WHERE device_id = ${env.deviceId}
          AND deleted_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM spaces s
            WHERE s.id = spaces_open_sessions.space_id
              AND (s.stopped_at IS NOT NULL OR s.ended_at IS NOT NULL)
          )
      `);
      if (rows.length === 0) return;
      await finishWriteWave(
        tx,
        Promise.all(
          rows.map((row) =>
            tx.run(sql`
              UPDATE spaces_open_sessions
              SET deleted_at = ${nowIso}
              WHERE id = ${row.id}
                AND deleted_at IS NULL
            `)
          )
        )
      );
      return;
    }
    await finishWriteWave(
      tx,
      tx.run(sql`
      UPDATE spaces_open_sessions
      SET deleted_at = ${nowIso}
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
  concerns: 'owner',
  startedByApp: true,
  sealsAtWrite: true,
  args: closeStoppedOpenSessionsMutation.args,
  run: closeStoppedOpenSessionsMutation.run,
});
