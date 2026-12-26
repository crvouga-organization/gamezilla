import { expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  createHistoryControls,
  type GameHistoryRow,
} from '@product/game-session-client/game-history-screen-view';
import { useHistoryNames } from '@product/game-session-client/use-history-names';
import {
  historySearchNeedsNames,
  useHistoryEffectiveQuery,
  useHistorySearch,
} from '@product/game-session-client/use-history-search';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { readingFrom } from './history-sql';

const OPPONENTS = 500;
const PAGE_SIZE = 128;

function records(): GameHistoryRow[] {
  return Array.from({ length: OPPONENTS }, (_, i) => ({
    id: String(i),
    numbered: true,
    endedAt: '2026-04-12T12:00:00Z',
    label: 'By resignation',
    clock: '5+0',
    outcome: 'won',
    players: [
      {
        person: `p${i}`,
        plainName: '',
        local: false,
        bot: false,
        rating: '1422',
      },
    ],
    notation: ['e4'],
  }));
}

async function database() {
  const rows = records();
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await db.run(
    sql`CREATE TABLE profile (id TEXT PRIMARY KEY, username TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO profile (id, username) VALUES ${bulk(rows.map(({ id }) => ['p' + id, 'opponent-' + id + '-x']))}`
  );
  return { db, rows };
}

async function mount() {
  const { db, rows } = await database();
  const { engine, settled, staggered, watches } = readingFrom(db);
  const [query, setQuery] = createSignal('');
  let nameReads = 0;
  const seen: { search?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    const effective = useHistoryEffectiveQuery(query);
    const names = useHistoryNames(
      () => historySearchNeedsNames(effective()),
      () => rows
    );
    seen.search = useHistorySearch(
      {
        effectiveQuery: effective,
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect: () => undefined,
        statistics: { wins: OPPONENTS, losses: 0, draws: 0 },
        get names() {
          nameReads++;
          return names();
        },
      },
      query
    );
    return null;
  }
  const view = render(() => (
    <SyncEngineProvider value={engine}>
      <ModerationProvider rules={shippedModerationRules()}>
        <Probe />
      </ModerationProvider>
    </SyncEngineProvider>
  ));
  flush();
  return {
    async close() {
      view.unmount();
      await db.disconnect();
    },
    watches,
    async stagger() {
      setQuery('@opponent-42-x');
      flush();
      seen.search?.matches();
      nameReads = 0;
      await staggered(() => seen.search?.matches());
      return nameReads;
    },
    async set(queryValue: string) {
      setQuery(queryValue);
      flush();
      await settled();
    },
    ids: () => seen.search?.matches().map((row) => row.id) ?? [],
  };
}

test('500 distinct opponents are loaded in profile pages, not one watch each, for opponent text', async () => {
  const sample = await mount();
  try {
    expect(sample.ids()).toHaveLength(OPPONENTS);
    expect(sample.watches).toHaveLength(0);
    await sample.set('opponent-42-x');
    expect(sample.watches.length).toBeGreaterThan(0);
    expect(sample.watches.length).toBeLessThanOrEqual(
      Math.ceil(OPPONENTS / PAGE_SIZE)
    );
    expect(sample.ids()).toEqual(['42']);
    await sample.set('@opponent-7-x');
    expect(sample.ids()).toEqual(['7']);
    expect(sample.watches.length).toBeLessThanOrEqual(
      Math.ceil(OPPONENTS / PAGE_SIZE)
    );
    await sample.set('');
    expect(sample.ids()).toHaveLength(OPPONENTS);
    expect(sample.watches.length).toBeLessThanOrEqual(
      Math.ceil(OPPONENTS / PAGE_SIZE)
    );
  } finally {
    await sample.close();
  }
});

test('pure date and rating searches skip profile names entirely', async () => {
  const sample = await mount();
  try {
    for (const query of [
      '2026-04',
      '2026-04-12',
      '2026-04-12..2026-04-12',
      '1422-',
      '1422+',
      '1422..1422',
      '2026-04 1422-',
      '2026-04-12 1422-',
    ]) {
      await sample.set(query);
      expect(sample.ids()).toHaveLength(OPPONENTS);
      expect(sample.watches).toHaveLength(0);
    }
  } finally {
    await sample.close();
  }
});

test('a date combined with opponent text loads names in pages and narrows by both', async () => {
  const sample = await mount();
  try {
    await sample.set('2026-04 opponent-42-x');
    expect(sample.watches.length).toBeLessThanOrEqual(
      Math.ceil(OPPONENTS / PAGE_SIZE)
    );
    expect(sample.ids()).toEqual(['42']);
    await sample.set('2026-05 opponent-42-x');
    expect(sample.ids()).toEqual([]);
    expect(sample.watches.length).toBeLessThanOrEqual(
      Math.ceil(OPPONENTS / PAGE_SIZE)
    );
    await sample.set('2026-04');
    expect(sample.ids()).toHaveLength(OPPONENTS);
    expect(sample.watches.length).toBeLessThanOrEqual(
      Math.ceil(OPPONENTS / PAGE_SIZE)
    );
  } finally {
    await sample.close();
  }
});

test('staggered profile pages trigger a single archive refresh', async () => {
  const sample = await mount();
  try {
    expect(await sample.stagger()).toBe(1);
    expect(sample.watches).toHaveLength(Math.ceil(OPPONENTS / PAGE_SIZE));
    expect(sample.ids()).toEqual(['42']);
  } finally {
    await sample.close();
  }
});
