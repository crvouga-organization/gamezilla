import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { createPuzzleContentMutation } from '@product/game-puzzle-shared/create-content-mutation';
import { publishPuzzleContentMutation } from '@product/game-puzzle-shared/publish-content-mutation';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  openConformanceDb,
  uniqueTables,
} from '@product/permissions-shared/world';
import { pileContent } from './pile-game';

export const CONTENT_BODY = {
  title: 'River',
  description: 'A gentle beginning',
  difficulty: 'Hard',
  definition: 'pile:3:white',
};

export type ContentFixture = {
  readonly db: SqlClient;
  readonly env: MutationEnv;
  readonly puzzlePacksCatalog: PuzzlePacksCatalog;
};

export async function createContentFixture(
  fixture: ContentFixture,
  args: {
    readonly id: string;
    readonly title: string;
    readonly kind?: 'puzzle' | 'pack';
    readonly definition?: string;
    readonly gameId?: string;
  }
): Promise<void> {
  await fixture.db.transaction((tx) =>
    createPuzzleContentMutation(fixture.puzzlePacksCatalog).run(
      { tx, env: fixture.env },
      {
        documentId: args.id,
        draftId: `${args.id}-first`,
        gameId: args.gameId ?? 'pile',
        kind: args.kind ?? 'puzzle',
        body: {
          ...CONTENT_BODY,
          title: args.title,
          definition: args.definition ?? CONTENT_BODY.definition,
        },
      }
    )
  );
}

export async function publishContentFixture(
  fixture: ContentFixture,
  id: string
): Promise<void> {
  await fixture.db.transaction((tx) =>
    publishPuzzleContentMutation(fixture.puzzlePacksCatalog).run(
      { tx, env: fixture.env },
      {
        documentId: id,
        draftId: `${id}-first`,
      }
    )
  );
}

export async function withContentFixture(
  run: (fixture: ContentFixture) => Promise<void>,
  database?: SqlClient
): Promise<void> {
  const db = database ?? (await openConformanceDb(CONTENT_TABLES));
  try {
    if (database !== undefined) {
      await db.connect();
      await reconcileSqliteSchema(
        db,
        registerTables(uniqueTables(CONTENT_TABLES))
      );
    }
    await run({
      db,
      puzzlePacksCatalog: createPuzzlePacksCatalog([
        { id: 'pile', puzzlePacks: pileContent() },
        { id: 'other-pile', puzzlePacks: pileContent('other-pile') },
      ]),
      env: {
        actorId: 'alice',
        deviceId: 'alice-phone',
        accountId: null,
        isAnon: true,
        now: () => new Date(0),
        createId: () => 'unused',
        contentRules: shippedModerationRules().current(),
      },
    });
  } finally {
    await db.disconnect();
  }
}
