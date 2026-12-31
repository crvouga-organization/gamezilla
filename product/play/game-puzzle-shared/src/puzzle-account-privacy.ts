import sql, { ident } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { CONTENT_TABLES } from './content-tables';

const PERSONAL_TABLES = [
  ...CONTENT_TABLES.map((table) => table.name),
  'chess_puzzle_profiles',
  'chess_puzzle_interactions',
  'chess_puzzle_rating_events',
  'chess_puzzle_feed_settings',
] as const;

export const PUZZLE_PRIVACY: AccountPrivacyContribution = {
  name: 'puzzle progress and preferences',
  tables: [
    'puzzle_content_attempts',
    'puzzle_content_positions',
    'puzzle_content_completions',
    'puzzle_content_daily_results',
    'puzzle_content_documents',
    'puzzle_content_publications',
    'puzzle_content_drafts',
    'puzzle_content_revisions',
    'puzzle_content_pack_items',
    'chess_puzzles',
    'chess_puzzle_profiles',
    'chess_puzzle_feed_settings',
    'chess_puzzle_rating_events',
    'chess_puzzle_interactions',
  ],
  snapshot: async (ctx) => {
    const { tx, env } = ctx;
    const entries = await mapSqlPerTable(
      PERSONAL_TABLES,
      async (table) =>
        [
          table,
          await tx.query(
            sql<
              Record<string, unknown>
            >`SELECT * FROM ${ident(table)} WHERE owner_id = ${env.actorId}`
          ),
        ] as const
    );
    const imports = await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT cursor AS filename, status, finished_at FROM chess_puzzle_load WHERE requested_by = ${env.actorId}`
    );
    return { ...Object.fromEntries(entries), puzzle_imports: imports };
  },
  withdrawalStatus: 'immediate',
  withdraw: async ({ tx, env }) => {
    const deletedAt = (env.serverNow ?? env.now)().toISOString();
    await mapSqlPerTable(PERSONAL_TABLES, async (table) => {
      await tx.run(
        sql`UPDATE ${ident(table)} SET deleted_at = ${deletedAt} WHERE owner_id = ${env.actorId}`
      );
    });
  },
  erase: async ({ tx, env }) => {
    await tx.run(sql`
      UPDATE puzzle_content_attempts SET owner_id = ${null}, puzzle_id = ${null}, source_id = ${null}, game_id = ${null}, pack_revision_id = ${null}, current_position_id = ${null}, activity_order = ${null}, active_ms = ${null}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_positions SET owner_id = ${null}, attempt_id = ${null}, parent_id = ${null}, history = ${null}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_completions SET owner_id = ${null}, puzzle_id = ${null}, puzzle_revision_id = ${null}, attempt_id = ${null}, position_id = ${null}, statistics = ${null}, best_moves = ${null}, best_duration_ms = ${null}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_daily_results SET owner_id = ${null}, game_id = ${null}, day = ${null}, puzzle_id = ${null}, outcome = ${null}, moves = ${null}, duration_ms = ${null}, hints = ${null}, stars = ${null}, started_at = ${null}, finished_at = ${null}, solved_at = ${null}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_documents SET owner_id = ${null}, status = ${'withdrawn'}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_publications SET owner_id = ${null}, status = ${'withdrawn'}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_drafts
      SET owner_id = ${null}, title = ${null}, description = ${null}, difficulty = ${null},
          definition = ${null}, validation_solution = ${null}, validation_issues = ${'[]'}, validation_status = ${'invalid'}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(sql`
      UPDATE puzzle_content_revisions
      SET owner_id = ${null}, title = ${null}, description = ${null}, difficulty = ${null}, definition = ${null}
      WHERE owner_id = ${env.actorId}
    `);
    await tx.run(
      sql`UPDATE puzzle_content_pack_items SET owner_id = ${null} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE chess_puzzle_interactions SET owner_id = ${null}, uci = ${null}, kind = ${null}, puzzle_id = ${null}, puzzle_rating = ${null}, solve_idx = ${null}, correct = ${null}, "at" = ${null} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE chess_puzzle_rating_events SET owner_id = ${null}, puzzle_id = ${null}, puzzle_rating = ${null}, outcome = ${null}, score_permille = ${null}, rating_before = ${null}, rating_after = ${null}, rating_deviation_before = ${null}, rating_deviation_after = ${null}, volatility_micros_after = ${null}, "at" = ${null} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE chess_puzzle_profiles SET owner_id = ${null}, rating = ${null}, rating_deviation = ${null}, volatility_micros = ${null}, last_interaction_at = ${null} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE chess_puzzle_feed_settings SET owner_id = ${null}, config = ${null} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE chess_puzzle_load SET requested_by = ${null}, cursor = ${null}, status = CASE WHEN status = ${'adding'} THEN ${'stopped'} ELSE status END WHERE requested_by = ${env.actorId}`
    );
  },
};
