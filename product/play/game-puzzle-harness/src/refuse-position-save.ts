import sql, { type Sql } from '@platform/sql-shared/sql';
import type { AttemptHistory } from '@product/game-puzzle-shared/attempt-types';

type PositionDb = {
  run(statement: Sql<unknown>): Promise<unknown>;
};

export async function refusePositionSave(db: PositionDb) {
  await db.run(sql`CREATE TEMP TRIGGER refuse_position_save
    BEFORE INSERT ON puzzle_content_positions BEGIN
    SELECT RAISE(ABORT, 'Device could not save the position'); END`);
  return () => db.run(sql`DROP TRIGGER refuse_position_save`);
}

export async function replacePositionHistory(
  db: PositionDb,
  positionId: string,
  history: AttemptHistory
): Promise<void> {
  await db.run(
    sql`UPDATE puzzle_content_positions SET history = ${JSON.stringify(history)} WHERE id = ${positionId}`
  );
}
