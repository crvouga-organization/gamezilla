import type { OwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import type { BrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import type { HarnessOpfsStore } from '@platform/sql-client-sqlite-web-shared/harness-opfs-sql-owner';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

export const HARNESS_DB_NAME = 'kv';

export type SqlClientWebBackend = 'web-harness-opfs' | 'emulates-sqlite';

export type SqlWebTab = {
  readonly id: string;
  readonly runtime: OwnerRuntime;
  open: boolean;
};

export type SqlClientWebState = {
  readonly faults: FaultRecorder;
  backend: SqlClientWebBackend;
  store: HarnessOpfsStore | null;
  broker: BrokerCore | null;
  epoch: number;
  appliedEpoch: number;
  wipes: number;
  readableWipes: number;
  rpcSeq: number;
  readonly tabs: Map<string, SqlWebTab>;
  readonly expected: Map<string, string>;
};

export type SqlClientWebSurface = {
  readonly session: Session;
  readonly board: SqlClientWebState;
  readonly tabIds: readonly string[];
  recovery?: {
    readonly ownerIssue: string | null;
    readonly rowIssue: string | null;
  };
};

export function createSqlClientWebState(): SqlClientWebState {
  return {
    faults: createFaultRecorder(),
    backend: 'web-harness-opfs',
    store: null,
    broker: null,
    epoch: 1,
    appliedEpoch: 0,
    wipes: 0,
    readableWipes: 0,
    rpcSeq: 0,
    tabs: new Map(),
    expected: new Map(),
  };
}

export function boardOf(surface: SqlClientWebSurface): SqlClientWebState {
  return surface.board;
}

export function requireStore(state: SqlClientWebState): HarnessOpfsStore {
  if (state.store === null) {
    throw new Error('sql-client.web harness: store node has not booted');
  }
  return state.store;
}

export function requireBroker(state: SqlClientWebState): BrokerCore {
  if (state.broker === null) {
    throw new Error('sql-client.web harness: broker has not booted');
  }
  return state.broker;
}

export function requireTab(state: SqlClientWebState, tabId: string): SqlWebTab {
  const tab = state.tabs.get(tabId);
  if (tab === undefined) {
    throw new Error(`sql-client.web harness: unknown tab ${tabId}`);
  }
  return tab;
}

export function nextRpcId(state: SqlClientWebState, prefix: string): string {
  state.rpcSeq += 1;
  return `${prefix}_${state.rpcSeq}`;
}
