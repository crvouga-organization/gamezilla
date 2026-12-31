import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import type { TopicMapEntry } from '@platform/sync-engine-shared/topic-map';
import * as z from 'zod';

const control = z.enum([
  'chess-premoves',
  'chess-legal-moves',
  'chess-last-move',
  'muted',
  'volume',
]);
export type GameControl = z.infer<typeof control>;
export type ControlLevel = {
  readonly control: GameControl;
  readonly level: number;
};

export const gameControlTopic: TopicMapEntry = {
  topics: (row, ctx) => [`user:${String(row['owner_id'] ?? ctx.actorId)}`],
};

export const saveGameControl = defineMutation({
  name: 'saveGameControl',
  concerns: 'owner',
  sealsAtWrite: true,
  args: z.strictObject({ control, level: z.number().int().min(0).max(100) }),
  async run({ env, tx }, { control: name, level }) {
    const owner = env.actorId;
    const iso = env.now().toISOString();
    await finishWriteWave(
      tx,
      tx.run(sql`
      INSERT INTO game_controls (id, owner_id, control, level, created_at, updated_at, deleted_at)
      VALUES (${`${owner}:${name}`}, ${owner}, ${name}, ${level}, ${iso}, ${iso}, ${null})
      ON CONFLICT (id) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at, deleted_at = ${null}
    `)
    );
  },
});

export const myGameControls = defineQuery({
  name: 'myGameControls',
  changesWith: 'owner',
  async run({ db, env }) {
    return {
      game_controls: await db.query(
        sql`SELECT * FROM game_controls WHERE owner_id = ${env.actorId} ORDER BY id`
      ),
    };
  },
});
