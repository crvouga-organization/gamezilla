import { createHash } from 'node:crypto';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { isResultQuery } from '@pkgs/sync-engine-shared-ts/queries-types';
import { topicRowId } from '@pkgs/sync-engine-shared-ts/tables';

export type QueryMetrics = {
  readonly statements: string[];
  waves: number;
  maxWaveStatements: number;
};

export function createMetrics(): QueryMetrics {
  return { statements: [], waves: 0, maxWaveStatements: 0 };
}

export function resetMetrics(metrics: QueryMetrics): void {
  metrics.statements.length = 0;
  metrics.waves = 0;
  metrics.maxWaveStatements = 0;
}

export function countingSqlClient(
  inner: SqlClient,
  metrics: QueryMetrics
): SqlClient {
  let inFlight = 0;
  let waveStatements = 0;
  return propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) => {
      if (inFlight === 0) {
        metrics.waves += 1;
        waveStatements = 0;
      }
      inFlight += 1;
      waveStatements += 1;
      if (waveStatements > metrics.maxWaveStatements) {
        metrics.maxWaveStatements = waveStatements;
      }
      metrics.statements.push(q.sql);
      return inner.query(q).finally(() => {
        inFlight -= 1;
      });
    },
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn, mode) => inner.transaction(fn, mode),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseQueryResponseBody(value: unknown): {
  readonly responses: readonly Record<string, unknown>[];
} {
  if (!isRecord(value) || !Array.isArray(value['responses'])) {
    throw new Error('expected { responses: [...] }');
  }
  const responses: Record<string, unknown>[] = [];
  for (const item of value['responses']) {
    if (!isRecord(item)) throw new Error('expected response record');
    responses.push(item);
  }
  return { responses };
}

export function stripCheckpoint(
  entry: Record<string, unknown>
): Record<string, unknown> {
  const { checkpoint: _ignored, ...rest } = entry;
  return rest;
}

export const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
export const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333333';
export const OTHER_USER_ID = '44444444-4444-4444-8444-444444444444';
const IDP_USER_ID = '55555555-5555-4555-8555-555555555555';
const SYNTHETIC_ACCOUNT_ID = '66666666-6666-4666-8666-666666666666';
const SYNTHETIC_IDP_USER_ID = '77777777-7777-4777-8777-777777777777';
export const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
export const OTHER_DEVICE_ID = '88888888-8888-4888-8888-888888888888';
const AUTH_SECRET = 'a'.repeat(48);
export const SESSION_TOKEN = 'signed-in-coalesce-token-1234567890';
export const SYNTHETIC_SESSION_TOKEN = 'synthetic-coalesce-token-1234567890';
export const SPACE_ID = 'space-coalesce-1';
export const NOW_ISO = '2026-12-18T12:34:56.789Z';
const EXPIRES_ISO = '2026-12-25T12:34:56.789Z';

async function seedSignedInChessContent(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (id, created_at, updated_at, match_id, white_id, black_id, outcome, deleted_at)
    VALUES (${'cg-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'m-1'}, ${SIGNED_IN_ID}, ${OTHER_USER_ID}, ${'white'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, created_at, updated_at, owner_id, game_id, deleted_at)
    VALUES (${'cp-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'cg-1'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_documents (id, created_at, updated_at, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, deleted_at)
    VALUES (${'doc-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'chess'}, ${'puzzle'}, ${'draft-own-1'}, ${'rev-own-1'}, ${1}, ${'published'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts (id, created_at, updated_at, document_id, owner_id, title, description, difficulty, definition, conflicted, validation_status, deleted_at)
    VALUES (${'draft-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-own-1'}, ${SIGNED_IN_ID}, ${'Own Puzzle'}, ${''}, ${'easy'}, ${'{}'}, ${false}, ${'valid'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, created_at, updated_at, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, deleted_at)
    VALUES (${'rev-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-own-1'}, ${SIGNED_IN_ID}, ${'chess'}, ${'puzzle'}, ${1}, ${'Own Puzzle'}, ${''}, ${'easy'}, ${'{}'}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, created_at, updated_at, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, deleted_at)
    VALUES (${'doc-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'chess'}, ${'puzzle'}, ${'rev-own-1'}, ${1}, ${'published'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_attempts (id, created_at, updated_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, deleted_at)
    VALUES (${'att-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'doc-own-1'}, ${'rev-own-1'}, ${'chess'}, ${'ordinary'}, ${null}, ${'pos-own-1'}, ${1}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_positions (id, created_at, updated_at, owner_id, attempt_id, parent_id, history, conflicted, deleted_at)
    VALUES (${'pos-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'att-own-1'}, ${null}, ${'{}'}, ${false}, ${null})
  `);
}

async function seedSpaceAndPuzzleContent(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (id, created_at, updated_at, title, host_id, host_account_id, host_member_id, visibility, deleted_at)
    VALUES (${'space-coalesce-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'Coalesce Space'}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${'private'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, created_at, updated_at, space_id, user_id, joined, deleted_at)
    VALUES (${`space-coalesce-1:${SIGNED_IN_ID}`}, ${NOW_ISO}, ${NOW_ISO}, ${'space-coalesce-1'}, ${SIGNED_IN_ID}, ${true}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_documents (id, created_at, updated_at, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, deleted_at)
    VALUES (${'doc-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'numberlink'}, ${'puzzle'}, ${'draft-c-1'}, ${'rev-c-1'}, ${1}, ${'published'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts (id, created_at, updated_at, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted, validation_status, validation_issues, validation_solution, deleted_at)
    VALUES (${'draft-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-c-1'}, ${ACTOR_ID}, ${null}, ${'Draft 1'}, ${''}, ${'easy'}, ${'{}'}, ${false}, ${'valid'}, ${'[]'}, ${'{}'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, created_at, updated_at, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, deleted_at)
    VALUES (${'rev-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-c-1'}, ${ACTOR_ID}, ${'numberlink'}, ${'puzzle'}, ${1}, ${'Rev 1'}, ${''}, ${'easy'}, ${'{}'}, ${1}, ${null}),
           (${'bundled:numberlink:pack-1:1'}, ${NOW_ISO}, ${NOW_ISO}, ${'bundled:numberlink:pack-1'}, ${'bundled'}, ${'numberlink'}, ${'pack'}, ${1}, ${'Pack 1'}, ${''}, ${'easy'}, ${'{"items":[]}'}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, created_at, updated_at, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, deleted_at)
    VALUES (${'doc-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'numberlink'}, ${'puzzle'}, ${'rev-c-1'}, ${1}, ${'published'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_attempts (id, created_at, updated_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, deleted_at)
    VALUES (${'att-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'doc-c-1'}, ${'rev-c-1'}, ${'numberlink'}, ${'ordinary'}, ${'bundled:numberlink:pack-1:1'}, ${'pos-c-1'}, ${1}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_positions (id, created_at, updated_at, owner_id, attempt_id, parent_id, history, conflicted, deleted_at)
    VALUES (${'pos-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'att-c-1'}, ${null}, ${'{}'}, ${false}, ${null})
  `);
}

async function seedSharedTopics(db: SqlClient): Promise<void> {
  const sharedTopics = new Set<string>();
  for (const def of Object.values(APP.queries)) {
    if (!isResultQuery(def) && def.sharedCacheTopic !== undefined) {
      sharedTopics.add(def.sharedCacheTopic);
    }
  }
  for (const topic of sharedTopics) {
    await db.run(sql`
      INSERT INTO sync_engine_topic_seq (id, created_at, updated_at, n, deleted_at)
      VALUES (${topicRowId(topic)}, ${NOW_ISO}, ${NOW_ISO}, ${1}, ${null})
      ON CONFLICT (id) DO NOTHING
    `);
  }
  await db.run(sql`
    INSERT INTO chess_puzzle_profiles (id, created_at, updated_at, owner_id, rating, rating_deviation, volatility_micros, last_interaction_at, deleted_at)
    VALUES (${'pp-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${1525}, ${120}, ${60000}, ${NOW_ISO}, ${null})
  `);
  await seedSpaceAndPuzzleContent(db);
}

export async function seedCoalesceUsers(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${ACTOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null}),
           (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
           (${OTHER_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
           (${SYNTHETIC_ACCOUNT_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
    VALUES (${DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
    VALUES (${IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'signedin@example.test'}, ${'SignedIn'}, ${null}),
           (${SYNTHETIC_IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'synthetic-bot@example.test'}, ${'SynthBot'}, ${null})
  `);
  const tokenHash = createHash('sha256')
    .update(`${AUTH_SECRET}\0${SESSION_TOKEN}`)
    .digest('hex');
  const syntheticTokenHash = createHash('sha256')
    .update(`${AUTH_SECRET}\0${SYNTHETIC_SESSION_TOKEN}`)
    .digest('hex');
  await db.run(sql`
    INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
    VALUES (${'sess-1'}, ${NOW_ISO}, ${NOW_ISO}, ${IDP_USER_ID}, ${tokenHash}, ${EXPIRES_ISO}, ${null}),
           (${'sess-synth'}, ${NOW_ISO}, ${NOW_ISO}, ${SYNTHETIC_IDP_USER_ID}, ${syntheticTokenHash}, ${EXPIRES_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
    VALUES (${'ea-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'google'}, ${'ext-1'}, ${JSON.stringify({ verified: true })}, ${null}),
           (${'ea-2'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'idp'}, ${IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null}),
           (${'ea-synth'}, ${NOW_ISO}, ${NOW_ISO}, ${SYNTHETIC_ACCOUNT_ID}, ${'idp'}, ${SYNTHETIC_IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null})
  `);
  await db.run(sql`
    INSERT INTO population_users (id, created_at, updated_at, account_id, username, email, region, paused, worker_id, device_id, generation, lease_until, deleted_at)
    VALUES (${'pop-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SYNTHETIC_ACCOUNT_ID}, ${'SynthBot'}, ${'synthetic-bot@example.test'}, ${'us'}, ${false}, ${'worker-1'}, ${DEVICE_ID}, ${1}, ${EXPIRES_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO profile (id, created_at, updated_at, username, username_norm, deleted_at)
    VALUES (${ACTOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'CoalescePlayer'}, ${'coalesceplayer'}, ${null}),
           (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'SignedPlayer'}, ${'signedplayer'}, ${null}),
           (${OTHER_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'OtherPlayer'}, ${'otherplayer'}, ${null}),
           (${SYNTHETIC_ACCOUNT_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'SynthBot'}, ${'synthbot'}, ${null})
  `);
  await seedSignedInChessContent(db);
  await seedSharedTopics(db);
}
