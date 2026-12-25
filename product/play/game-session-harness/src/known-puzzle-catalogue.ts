import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  admitCataloguePuzzle,
  insertNewCatalogueRows,
} from '@product/game-puzzle-shared/puzzle-catalogue';
import type { TurnHarnessGame } from './harness-game';

const SEEDED_AT = new Date(1_700_000_000_000).toISOString();

export async function seedKnownPuzzles(
  sqlClient: SqlClient,
  turnGames: TurnGames,
  games: readonly TurnHarnessGame[]
): Promise<void> {
  const rows = games.flatMap((game) =>
    (game.fixtures.puzzles ?? []).map((fixture) => {
      const admission = admitCataloguePuzzle(turnGames, {
        record: fixture.record,
        source: { url: null, tags: [] },
      });
      if (!admission.ok) throw new Error(`${game.label}: ${admission.detail}`);
      return admission.row;
    })
  );
  await insertNewCatalogueRows(sqlClient, rows, SEEDED_AT);
}
