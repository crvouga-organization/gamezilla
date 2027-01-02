import { expect, test } from 'bun:test';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { DECLARED_SCHEMAS } from '@product/app-shell-server/reconcile-declared-schemas';
import { RETIRED_DECLARED_INDEX_NAMES } from '@product/app-shell-server/reconcile-postgres';
import { appSchema } from '@product/app-shell-shared/app-schema';

const REDUNDANT_DECLARED_INDEXES: readonly (readonly [
  string,
  readonly string[],
])[] = [
  ['billing_subscriptions', ['account_id']],
  ['chess_multiplayer_games', ['white_id']],
  ['chess_multiplayer_games', ['black_id']],
  ['chess_multiplayer_games', ['red_id']],
  ['chess_multiplayer_games', ['blue_id']],
  ['chess_puzzle_interactions', ['owner_id', 'activity_order']],
  ['chess_puzzle_rating_events', ['owner_id', 'at']],
  ['chess_puzzles', ['rating', 'popularity', 'nb_plays']],
  ['puzzle_content_attempts', ['owner_id', 'game_id', 'activity_order']],
  ['puzzle_content_documents', ['owner_id']],
  ['puzzle_content_drafts', ['document_id']],
  ['puzzle_content_drafts', ['owner_id']],
  ['puzzle_content_positions', ['owner_id']],
  ['puzzle_content_publications', ['game_id', 'published_at']],
  ['spaces', ['host_member_id']],
  ['spaces', ['host_account_id']],
];

test('retires every declared index that is prefix-covered by an automatic or replacement index', () => {
  const { indexes } = appSchema.snapshot();
  for (const [table, columns] of REDUNDANT_DECLARED_INDEXES) {
    const fingerprint = indexFingerprintName(table, columns);
    expect(RETIRED_DECLARED_INDEX_NAMES).toContain(fingerprint);
    expect(indexes).not.toContainEqual([table, ...columns]);
  }
});

// A retired name is dropped after every build, so the index would never stay.
test('no declared index is on the retired list', () => {
  const declared = DECLARED_SCHEMAS.flatMap((schema) => {
    const { indexes, uniqueIndexes } = schema.snapshot();
    return [
      ...indexes.map(([table, ...columns]) =>
        indexFingerprintName(table, columns)
      ),
      ...uniqueIndexes.map(([table, ...columns]) =>
        indexFingerprintName(table, columns, true)
      ),
    ];
  });
  expect(
    declared.filter((name) => RETIRED_DECLARED_INDEX_NAMES.includes(name))
  ).toEqual([]);
});

test('no declared non-unique index is prefix-covered by another declared index on the same table', () => {
  const allIndexes: {
    readonly table: string;
    readonly columns: readonly string[];
    readonly unique: boolean;
  }[] = [];
  for (const schema of DECLARED_SCHEMAS) {
    const snap = schema.snapshot();
    for (const [table, ...columns] of snap.indexes) {
      allIndexes.push({ table, columns, unique: false });
    }
    for (const [table, ...columns] of snap.uniqueIndexes) {
      allIndexes.push({ table, columns, unique: true });
    }
  }
  const redundant: string[] = [];
  for (const candidate of allIndexes) {
    if (candidate.unique) continue;
    const coveredBy = allIndexes.find(
      (other) =>
        other !== candidate &&
        other.table === candidate.table &&
        other.columns.length >= candidate.columns.length &&
        candidate.columns.every((col, idx) => other.columns[idx] === col) &&
        (other.columns.length > candidate.columns.length || other.unique)
    );
    if (coveredBy !== undefined) {
      redundant.push(
        `${candidate.table} (${candidate.columns.join(', ')}) covered by (${coveredBy.columns.join(', ')})`
      );
    }
  }
  expect(redundant).toEqual([]);
});

test('retires the live-session heartbeat index that the wider partial index replaces', () => {
  const table = 'population_live_sessions';
  const { partialIndexes = [] } = appSchema.snapshot();
  expect(RETIRED_DECLARED_INDEX_NAMES).toContain(
    indexFingerprintName(table, ['heartbeat_at'], false, ['deleted_at'])
  );
  expect(
    partialIndexes
      .filter((index) => index.table === table)
      .map((index) => index.columns.join())
  ).toEqual(['heartbeat_at,account_id']);
});
