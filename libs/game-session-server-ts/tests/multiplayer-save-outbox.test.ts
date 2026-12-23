import { expect, test } from 'bun:test';
import { MultiplayerGameChanged } from '@libs/game-matchmaking-shared-ts/match-room';
import { MultiplayerDeadline } from '@libs/game-matchmaking-shared-ts/multiplayer-deadline';
import {
  DISMISS_RESULT_NOTICE_ACTION,
  MULTIPLAYER_NOTICE_NAMESPACE,
  MULTIPLAYER_RESULT_NOTICE,
  MULTIPLAYER_TURN_NOTICE,
  MultiplayerNoticesDue,
} from '@libs/game-matchmaking-shared-ts/multiplayer-notices';
import {
  createMultiplayerNoticesConsumer,
  registerMultiplayerNoticeActions,
} from '@libs/game-session-server-ts/multiplayer-notices-consumer';
import { registerMatchRoomConsumers } from '@libs/game-session-server-ts/multiplayer-room-server';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { dispatchNotificationAction } from '@libs/notifications-server-ts/action-registry';
import { rowToNotification } from '@libs/notifications-shared-ts/row-mapper';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';

const stubRules: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);

function unreadSqlClient(): SqlClient {
  const reject = (): Promise<never> => Promise.reject(new Error('reread'));
  return {
    connect: reject,
    disconnect: reject,
    query: reject,
    run: reject,
    transaction: reject,
    prepare: () => ({ query: reject, run: reject }),
  };
}

function testRooms(sent: string[]): RoomServicePort {
  return {
    send: (topic) =>
      new Promise((resolve) => {
        sent.push(topic);
        resolve({ ok: true, state: {} });
      }),
    read: () => Promise.resolve({}),
    disconnect: () => Promise.resolve(undefined),
    sendAndDisconnect: () => Promise.resolve({ ok: true, state: {} }),
    hasAuthority: () => Promise.resolve(false),
    setAvailability: () => Promise.resolve(undefined),
    eraseIdentity: () => Promise.resolve(undefined),
  };
}

test('an elapsed deadline cannot run a second projection on the rematch request', () => {
  const registry = new OutboxConsumerRegistry();
  createGameSessionServer(testRooms([]), GAMES).registerOutbox?.(registry);
  expect(
    registry
      .consumersForType(MultiplayerDeadline.type)
      .map((consumer) => consumer.delivery)
  ).toEqual(['background']);
});

test('match room state tells the room the saved game without reading it again', async () => {
  const sent: {
    topic: string;
    commandId: string;
    payload: Parameters<RoomServicePort['send']>[2];
  }[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, {
    ...testRooms([]),
    send: (topic, commandId, payload) =>
      new Promise((resolve) => {
        sent.push({ topic, commandId, payload });
        resolve({ ok: true, state: {} });
      }),
  });
  const consumer = registry.consumersForType(MultiplayerGameChanged.type)[0];
  const prepare = consumer?.prepareAndBind;
  expect(prepare).toBeDefined();
  const db = unreadSqlClient();
  const bound = await prepare?.(
    {
      db,
      clock: { now: () => 0 },
      createId: () => 'fresh-command',
      eventId: 'publication-1',
    },
    DAILY_GAME_ROW
  );
  expect(sent).toEqual([
    {
      topic: 'chess-match:game-1',
      commandId: 'match-publication:publication-1',
      payload: MultiplayerGameChanged(DAILY_GAME_ROW),
    },
  ]);
  expect(
    await bound?.({
      tx: db,
      clock: { now: () => 0 },
      createId: () => 'fresh-command',
    })
  ).toBeUndefined();
});

test('match-room-state consumer prepares room delivery outside any SQL transaction', () => {
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, testRooms([]));
  const consumer = registry.consumersForType(MultiplayerGameChanged.type)[0];
  expect(consumer).toBeDefined();
  expect(consumer?.prepareAndBind).toBeDefined();
  expect(
    registry.all().map(({ id, writesNothing }) => ({ id, writesNothing }))
  ).toEqual([
    { id: 'chess.match-room-state', writesNothing: true },
    { id: 'chess.match-room-membership', writesNothing: true },
  ]);
});

const DAILY_GAME_ROW = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  fen: 'stub:1',
  pgn: '',
  revision: 1,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  time_control: '1d',
  white_ms: 86_400_000,
  black_ms: 86_400_000,
  red_ms: null,
  blue_ms: null,
  clock_at_ms: 1_000,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  draw_votes: null,
  rematch_votes: null,
  setup_ready: null,
};

function storedTurnNotice(id: string) {
  return {
    id,
    user_id: 'bob',
    source_namespace: MULTIPLAYER_NOTICE_NAMESPACE,
    source_type: MULTIPLAYER_TURN_NOTICE,
    source_id: 'game-1',
    category: 'action_required',
    priority: 10,
    group_key: `${MULTIPLAYER_NOTICE_NAMESPACE}:multiplayer-turns`,
    title: 'Your turn',
    subtitle: null,
    body: null,
    icon_key: null,
    avatar_fallback_label: null,
    avatar_config: null,
    deep_link_path: null,
    deep_link_params: null,
    actions: null,
    payload: '{}',
    expires_at: null,
    read_at: null,
    archived_at: null,
    dismissed_at: null,
    active: true,
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  };
}

function isRowObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function isRowRecords<T extends Record<string, unknown>>(
  rows: readonly unknown[]
): rows is T[] {
  return rows.every(isRowObject);
}

function valueText(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  ) {
    return String(value);
  }
  return fallback;
}

function noticeFixtureRows(
  text: string,
  values: readonly unknown[],
  includeProfiles: boolean
): unknown[] {
  if (text.includes('multiplayer_games')) return [DAILY_GAME_ROW];
  if (includeProfiles && text.includes('FROM profile')) {
    const id = valueText(values[0], '');
    return [{ id, username: id, avatar_config: null }];
  }
  if (includeProfiles && text.includes('FROM notifications')) {
    return [storedTurnNotice(valueText(values[0], 'n-1'))];
  }
  return [];
}

function createNoticeTx(
  includeProfiles: boolean,
  statements?: string[]
): SqlTx {
  return {
    query: <T extends Record<string, unknown>>(q: {
      readonly sql: string;
      readonly values: readonly unknown[];
    }): Promise<T[]> =>
      new Promise<T[]>((resolve) => {
        const text = q.sql.trim();
        statements?.push(text);
        const rows = noticeFixtureRows(text, q.values, includeProfiles);
        if (!isRowRecords<T>(rows)) throw new TypeError('fake rows');
        resolve(rows);
      }),
    run: () =>
      Promise.resolve({
        changes: includeProfiles ? 1 : 0,
        lastInsertRowid: 0,
      }),
  };
}

test('multiplayer-notices consumer reads each player profile once and skips notifications when no profiles exist', async () => {
  const consumer = createMultiplayerNoticesConsumer(GAMES);
  const statements: string[] = [];
  let id = 0;
  const result = await consumer.handler(
    {
      tx: createNoticeTx(true, statements),
      clock: { now: () => 2_000 },
      createId: () => `id-${++id}`,
    },
    MultiplayerNoticesDue({ gameId: 'game-1' }).payload
  );

  expect(
    statements.filter((text) => text.includes('FROM profile'))
  ).toHaveLength(2);
  expect(
    statements.filter((text) => text.includes('SET read_at = NULL'))
  ).toEqual([]);
  expect(result?.notifyUserIds).toEqual(['alice', 'bob']);

  const emptyResult = await consumer.handler(
    {
      tx: createNoticeTx(false),
      clock: { now: () => 2_000 },
      createId: () => `id-${++id}`,
    },
    MultiplayerNoticesDue({ gameId: 'game-1' }).payload
  );
  expect(emptyResult?.notifyUserIds ?? []).toEqual([]);
});

test('multiplayer-notices consumer reconciles players concurrently and folds resurface into upsert', async () => {
  const consumer = createMultiplayerNoticesConsumer(GAMES);
  const runs: string[] = [];
  let inFlight = 0;
  let peakInFlight = 0;
  const delay = () => new Promise<void>((resolve) => setImmediate(resolve));
  const trackedTx: SqlTx = {
    query: async <T extends Record<string, unknown>>(q: {
      readonly sql: string;
      readonly values: readonly unknown[];
    }): Promise<T[]> => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await delay();
      try {
        const rows = noticeFixtureRows(q.sql.trim(), q.values, true);
        if (!isRowRecords<T>(rows)) throw new TypeError('fake rows');
        return rows;
      } finally {
        inFlight -= 1;
      }
    },
    run: async (q) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      runs.push(q.sql.trim());
      await delay();
      try {
        return { changes: 1, lastInsertRowid: 0 };
      } finally {
        inFlight -= 1;
      }
    },
  };
  let id = 0;
  const result = await consumer.handler(
    {
      tx: trackedTx,
      clock: { now: () => 2_000 },
      createId: () => `id-${++id}`,
    },
    MultiplayerNoticesDue({ gameId: 'game-1' }).payload
  );
  expect(result?.notifyUserIds).toEqual(['alice', 'bob']);
  expect(peakInFlight).toBeGreaterThanOrEqual(2);
  expect(
    runs.some((text) =>
      text.startsWith('UPDATE notifications\n       SET read_at')
    )
  ).toBe(false);
  expect(runs.some((text) => text.includes('read_at = NULL'))).toBe(true);
});

function createDismissNoticeDb(
  dismissedRow: Record<string, unknown>,
  updated: boolean
): SqlClient {
  const client: SqlClient = {
    connect: () => Promise.resolve(undefined),
    disconnect: () => Promise.resolve(undefined),
    query: <T extends Record<string, unknown>>(q: {
      readonly sql: string;
    }): Promise<T[]> =>
      new Promise<T[]>((resolve) => {
        const text = q.sql.trim();
        const rows = text.includes('multiplayer_games')
          ? [DAILY_GAME_ROW]
          : updated && text.includes('UPDATE notifications')
            ? [dismissedRow]
            : [];
        if (!isRowRecords<T>(rows)) throw new TypeError('fake rows');
        resolve(rows);
      }),
    run: () =>
      Promise.resolve({ changes: updated ? 1 : 0, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unexpected prepare');
    },
    transaction: async (fn) => {
      return fn(client);
    },
  };
  return client;
}

test('dismissing a multiplayer result notice via inbox action returns captured notification row images', async () => {
  registerMultiplayerNoticeActions();
  const activeRow = {
    ...storedTurnNotice('n-res-1'),
    source_type: MULTIPLAYER_RESULT_NOTICE,
    category: 'informational' as const,
    group_key: 'chess:multiplayer-results',
    payload: JSON.stringify({ gameId: 'game-1' }),
    actions: JSON.stringify([]),
  };
  const dismissedRow = {
    ...activeRow,
    dismissed_at: '1970-01-01T00:00:02.000Z',
  };
  const interaction = rowToNotification(activeRow);
  const updatedEffects = await dispatchNotificationAction({
    db: createDismissNoticeDb(dismissedRow, true),
    actorId: 'alice',
    deviceId: 'phone',
    interaction,
    actionId: DISMISS_RESULT_NOTICE_ACTION,
    clock: { now: () => 2_000 },
    createId: () => 'id-1',
  });
  expect(updatedEffects.notifyUserIds).toEqual(['alice']);
  expect(updatedEffects.tables).toEqual(['notifications']);
  expect(updatedEffects.rows?.['notifications']).toEqual([dismissedRow]);

  const noopEffects = await dispatchNotificationAction({
    db: createDismissNoticeDb(dismissedRow, false),
    actorId: 'alice',
    deviceId: 'phone',
    interaction,
    actionId: DISMISS_RESULT_NOTICE_ACTION,
    clock: { now: () => 2_000 },
    createId: () => 'id-2',
  });
  expect(noopEffects.notifyUserIds).toEqual([]);
  expect(noopEffects.rows).toBeUndefined();
});

test('separate publications at one move number reach the room and retries reuse their receipt', async () => {
  const ids: string[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, {
    ...testRooms([]),
    send: (_topic, commandId) =>
      new Promise((resolve) => {
        ids.push(commandId);
        resolve({ ok: true, state: {} });
      }),
  });
  const prepare = registry.get('chess.match-room-state')?.prepareAndBind;
  if (!prepare) throw Error('Missing room consumer');
  const db = unreadSqlClient();
  const change = (eventId: string, outcome: string) =>
    prepare(
      { db, clock: { now: () => 0 }, createId: () => 'unused', eventId },
      { ...DAILY_GAME_ROW, outcome }
    );
  await change('begin', 'ongoing');
  await change('end', 'aborted');
  await change('end', 'aborted');
  expect(ids[1]).not.toBe(ids[0]);
  expect(ids[2]).toBe(ids[1]);
});

function createSoloSearchWaveTx() {
  let inFlight = 0;
  let waves = 0;
  const statements: { readonly sql: string; readonly wave: number }[] = [];
  const track = async <T>(text: string, result: T): Promise<T> => {
    if (inFlight === 0) waves += 1;
    const wave = waves;
    inFlight += 1;
    statements.push({ sql: text, wave });
    await Promise.resolve();
    await Promise.resolve();
    inFlight -= 1;
    return result;
  };
  const tx: SqlTx = {
    query: async <T extends Record<string, unknown>>(query: {
      readonly sql: string;
    }) => {
      const rows: unknown[] = query.sql.includes('chess_opponent_searches')
        ? [{ id: 'search-alice', owner_id: 'alice' }]
        : query.sql.includes('INSERT INTO outbox_deliveries')
          ? [{ id: 'del-1' }]
          : [];
      if (!isRowRecords<T>(rows)) throw new TypeError('fake rows');
      return track(query.sql, rows);
    },
    run: (query) => track(query.sql, { changes: 1, lastInsertRowid: 0 }),
  };
  return { tx, statements, waves: () => waves };
}

test('form-opponent-match pipelines waiting partition check and retry search lookup into one wave on solo search', async () => {
  const matchmakingGames = createTurnGames([
    {
      rules: stubRules,
      capabilities: {
        matchmaking: {
          clockChoices: true as const,
          namespace: '',
          notice: {
            side: (side) => side,
            ending: () => undefined,
            timeoutDraw: () => 'drawn on time',
          },
        },
        history: { record: () => '' },
      },
      unprefixedNamespace: true as const,
    },
  ]);
  const registry = new OutboxConsumerRegistry();
  createGameSessionServer(testRooms([]), matchmakingGames).registerOutbox?.(
    registry
  );
  const consumer = registry.get('chess.form-opponent-match');
  expect(consumer).toBeDefined();
  const tracked = createSoloSearchWaveTx();
  const outcome = await consumer?.handler(
    { tx: tracked.tx, clock: { now: () => 1_000 }, createId: () => 'id-1' },
    { ownerId: 'alice' }
  );
  expect(outcome?.notifyUserIds).toEqual([]);
  expect(tracked.waves()).toBeLessThanOrEqual(2);
  const partitionsWave = tracked.statements.find((entry) =>
    entry.sql.includes('SELECT DISTINCT w.partition_signature')
  )?.wave;
  const waitingWave = tracked.statements.find((entry) =>
    entry.sql.includes('FROM matchmaking_waiting AS w')
  )?.wave;
  expect(partitionsWave).toBe(1);
  expect(waitingWave).toBe(1);
});
