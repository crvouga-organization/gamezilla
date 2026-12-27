import { assert } from '@platform/assert-shared/singleton';
import {
  combineFaults,
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import {
  corruptHarnessOpfsStore,
  fillHarnessOpfsPool,
} from '@platform/sql-client-sqlite-web-shared/harness-opfs-sql-owner';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { startStore, startTab } from './nodes';
import { persistImage } from './owners';
import {
  connectTab,
  disconnectTab,
  ensureOwnerClient,
  killTab,
  ownerTabId,
} from './ownership';
import { readToyRow, readToyRows, writeToyRow } from './toy-kv';
import type { SqlClientWebBackend, SqlClientWebSurface } from './types';
import { boardOf, HARNESS_DB_NAME, requireBroker, requireStore } from './types';
import { recoverCache, WEB_RECOVERY } from './web-recovery';

function range(n: number): number[] {
  assert.inRange(
    n,
    1,
    1024,
    'sql-client harness tab count must be within valid bounds'
  );
  return Array.from({ length: n }, (_, i) => i);
}

const KEYS = ['a', 'b', 'c'] as const;
const VALUES = ['1', '2', ''] as const;

type SqlClientWebArgs = {
  readonly tabCount: number;
  readonly poolCapacity: number;
  readonly schemaEpoch: number;
  readonly backend: SqlClientWebBackend;
};

const SQL_CLIENT_WEB_ARGS: SqlClientWebArgs = {
  tabCount: 2,
  poolCapacity: 6,
  schemaEpoch: 1,
  backend: 'web-harness-opfs',
};

const arbSqlClientWebArgs = (): fc.Arbitrary<SqlClientWebArgs> =>
  fc.record({
    tabCount: fc.integer({ min: 1, max: 3 }),
    poolCapacity: fc.constantFrom(2, 6),
    schemaEpoch: fc.constant(1),
    backend: fc.constantFrom<SqlClientWebBackend>(
      'web-harness-opfs',
      'emulates-sqlite'
    ),
  });

export function tabIdList(s: SqlClientWebSurface): string[] {
  return [...s.tabIds];
}

export function ownerId(s: SqlClientWebSurface): string | null {
  return ownerTabId(boardOf(s));
}

export async function ownerRows(
  s: SqlClientWebSurface
): Promise<Record<string, string>> {
  const client = await ensureOwnerClient(boardOf(s));
  if (client === null) return {};
  return Object.fromEntries(await readToyRows(client));
}

function openOwnerCount(s: SqlClientWebSurface): number {
  return [...boardOf(s).tabs.values()].filter((t) => t.open).length;
}

export async function get(
  s: SqlClientWebSurface,
  tabId: string,
  key: string
): Promise<string | null> {
  const state = boardOf(s);
  const tab = state.tabs.get(tabId);
  if (tab?.open) {
    return readToyRow(tab.runtime.getClient(), key);
  }
  const client = await ensureOwnerClient(state);
  if (client === null) return null;
  return readToyRow(client, key);
}

export const connect = defineAction({
  name: 'connect',
  enabled: (s: SqlClientWebSurface) => tabIdList(s).length > 0,
  weight: 3,
  sample: (s: SqlClientWebSurface) => gen(fc.constantFrom(...tabIdList(s))),
  act: async (s: SqlClientWebSurface, tabId: string) => {
    await connectTab(boardOf(s), tabId);
  },
});

const disconnect = defineAction({
  name: 'disconnect',
  enabled: (s: SqlClientWebSurface) => tabIdList(s).length > 0,
  weight: 3,
  sample: (s: SqlClientWebSurface) => gen(fc.constantFrom(...tabIdList(s))),
  act: async (s: SqlClientWebSurface, tabId: string) => {
    await disconnectTab(boardOf(s), tabId);
  },
});

export type PutArgs = {
  readonly tabId: string;
  readonly key: string;
  readonly value: string;
};

export const put = defineAction({
  name: 'put',
  enabled: (s: SqlClientWebSurface) => tabIdList(s).length > 0,
  weight: 3,
  sample: (s: SqlClientWebSurface) =>
    gen(
      fc.record({
        tabId: fc.constantFrom(...tabIdList(s)),
        key: fc.constantFrom(...KEYS),
        value: fc.constantFrom(...VALUES),
      })
    ),
  act: async (s: SqlClientWebSurface, payload: PutArgs) => {
    const state = boardOf(s);
    const client = await connectTab(state, payload.tabId);
    if (client === null) return;
    await writeToyRow(client, payload.key, payload.value);
    state.expected.set(payload.key, payload.value);
    persistImage(state, client);
  },
});

export const killTabAction = defineAction({
  name: 'killTab',
  enabled: (s: SqlClientWebSurface) => tabIdList(s).length > 0,
  sample: (s: SqlClientWebSurface) => gen(fc.constantFrom(...tabIdList(s))),
  act: async (s: SqlClientWebSurface, tabId: string) => {
    await killTab(boardOf(s), tabId);
  },
});

export const fillPool = defineAction({
  name: 'fillPool',
  act: (s: SqlClientWebSurface) => {
    fillHarnessOpfsPool(requireStore(boardOf(s)));
  },
});

function releasePool(s: SqlClientWebSurface): void {
  requireStore(boardOf(s)).paths.clear();
}

export const freePool = defineAction({
  name: 'freePool',
  act: releasePool,
});

export function wipeCount(s: SqlClientWebSurface): number {
  return boardOf(s).wipes;
}

export const corruptStore = defineAction({
  name: 'corruptStore',
  act: (s: SqlClientWebSurface) => {
    corruptHarnessOpfsStore(requireStore(boardOf(s)));
  },
});

export const bumpEpoch = defineAction({
  name: 'bumpEpoch',
  act: (s: SqlClientWebSurface) => {
    boardOf(s).epoch += 1;
  },
});

const inSync = defineProperty({
  name: 'inSync',
  check: async (s: SqlClientWebSurface) => {
    const owners = openOwnerCount(s);
    if (owners > 1) {
      throw new Error(`sql-client.web.multi-owner: ${owners}`);
    }
    if (boardOf(s).readableWipes > 0) {
      throw new Error('sql-client.web.erased-readable-store');
    }
    if (owners === 0) return;
    const rows = await ownerRows(s);
    for (const [key, want] of boardOf(s).expected) {
      const got = rows[key] ?? null;
      if (got !== want) {
        throw new Error(
          `sql-client.web.stale-read: ${key}=${String(got)} want ${want}`
        );
      }
    }
  },
});

const sqlClientWeb = defineSystem<SqlClientWebSurface, SqlClientWebArgs>({
  name: 'sql-client.web',
  args: SQL_CLIENT_WEB_ARGS,
  sample: () => gen(arbSqlClientWebArgs()),
  create(session, args) {
    assert.positiveInteger(
      args.poolCapacity,
      'freeing the pool must leave a handle for the database'
    );
    const storeSession = session.fork('store');
    const { board } = startStore(storeSession, {
      poolCapacity: args.poolCapacity,
      schemaEpoch: args.schemaEpoch,
      backend: args.backend,
    });
    const tabIds = range(args.tabCount).map((i) => `t${String(i)}`);
    for (const id of tabIds) {
      const { runtime } = startTab(session.fork(id), board, id);
      session.onDispose(async () => {
        if (board.tabs.get(id)?.open) await runtime.close();
      });
    }
    return { session, board, tabIds } satisfies SqlClientWebSurface;
  },
  runtimes: [
    defineRuntime({
      default: true,
      name: 'virtual',
      create: () => virtualTimeRuntime(),
    }),
  ],
  actions: [
    connect,
    disconnect,
    put,
    killTabAction,
    fillPool,
    freePool,
    corruptStore,
    bumpEpoch,
  ],
  properties: [inSync],
});

export const SQL_CLIENT_WEB_DEFINITION = {
  id: 'browser-database/sql-client-web',
  title: 'Share a local SQL cache between tabs',
  domain: 'persistence',
  sources: [
    'platform/sql/sql-client-harness',
    'platform/sql/sql-client-sqlite-web-client',
    'platform/sql/sql-client-sqlite-web-shared',
  ],
  mechanisms: ['model-based', 'invariant', 'fault-injection'],
  simulation:
    'Tabs use the real broker and owner runtime with simulated browser storage or an in-memory SQLite database.',
  system: sqlClientWeb,
  watchFaults: combineFaults<SqlClientWebSurface>(
    directFaults(({ board }) => {
      const connected = requireBroker(board).getSlot(HARNESS_DB_NAME)?.portIds;
      const choices = Array.from(connected ?? [], (id) => [id]);
      return { killTab: { choices, evidence: choices.length } };
    }),
    ({ board }) => board.faults.watch('fillPool', 'corruptStore')
  ),
  invariants: [
    {
      id: 'sql-client.in-sync',
      property: inSync.name,
      contract:
        'At most one tab owns the cache. It keeps every expected value and never wipes a readable store.',
      domain: 'persistence',
      guarantee: 'safety',
      scope: 'all tabs sharing a database',
      timing: 'step',
      severity: 'critical',
      evidence: 'open owners, readable store wipes and the current owner rows',
      basis: 'platform/sql/sql-client-harness/tests/sql-client-web.test.ts',
      needs: [],
      trust: 'proven',
    },
    ...WEB_RECOVERY,
  ],
  faults: {
    killTab: {
      fault: 'disconnect',
      boundary: 'tab to broker',
      level: 'ordinary',
      contract: 'A tab can disappear without disconnecting first.',
    },
    fillPool: {
      fault: 'resource-exhaustion',
      boundary: 'browser file pool',
      level: 'ordinary',
      contract:
        'No unallocated file handle may remain when a tab opens its cache.',
    },
    corruptStore: {
      fault: 'persistence-failure',
      boundary: 'local database file',
      level: 'harsh',
      contract: 'The next owner can encounter an unreadable stored image.',
    },
  },
  observe: (surface) => ({
    owner: ownerId(surface),
    wipes: wipeCount(surface),
    rows: surface.board.expected.size,
    epoch: surface.board.epoch,
    backend: surface.board.backend,
  }),
  settle: async ({ surface }) => {
    releasePool(surface);
    surface.recovery = await recoverCache(surface, (tabId, key, value) =>
      put.act(surface, { tabId, key, value })
    );
  },
  elapse: { minMs: 0, maxMs: 5_000 },
  maxSteps: 10,
} satisfies SystemDefinition<SqlClientWebSurface>;

export const SQL_CLIENT_WEB_TARGET = systemTarget(SQL_CLIENT_WEB_DEFINITION);
