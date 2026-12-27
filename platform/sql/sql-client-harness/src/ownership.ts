import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { BrokerPort } from '@platform/sql-client-sqlite-web-shared/broker-core';
import { isSqlOwnerCapacityError } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import { persistImage } from './owners';
import type { SqlClientWebState } from './types';
import {
  HARNESS_DB_NAME,
  nextRpcId,
  requireBroker,
  requireStore,
  requireTab,
} from './types';

export function tabPort(tabId: string): BrokerPort {
  return { id: tabId, postMessage: () => undefined };
}

function flushBroker(): Promise<void> {
  return Promise.resolve()
    .then(() => undefined)
    .then(() => undefined)
    .then(() => undefined);
}

export function ownerTabId(state: SqlClientWebState): string | null {
  return requireBroker(state).getSlot(HARNESS_DB_NAME)?.ownerPortId ?? null;
}

function isTabConnected(state: SqlClientWebState, tabId: string): boolean {
  const slot = requireBroker(state).getSlot(HARNESS_DB_NAME);
  return slot?.portIds.has(tabId) ?? false;
}

async function closeTabRuntime(
  state: SqlClientWebState,
  tabId: string
): Promise<void> {
  const tab = requireTab(state, tabId);
  if (!tab.open) return;
  tab.open = false;
  await tab.runtime.close();
}

export async function ensureOwnerClient(
  state: SqlClientWebState
): Promise<SqlClient | null> {
  const elected = ownerTabId(state);
  for (const tab of state.tabs.values()) {
    if (tab.id === elected) continue;
    await closeTabRuntime(state, tab.id);
  }
  if (elected === null) return null;
  const tab = requireTab(state, elected);
  if (!tab.open) {
    const destructiveOpen =
      state.appliedEpoch !== state.epoch ||
      (state.backend === 'web-harness-opfs' && requireStore(state).corrupt);
    try {
      await tab.runtime.open();
    } catch (error) {
      if (isSqlOwnerCapacityError(error)) return null;
      throw error;
    }
    if (destructiveOpen) state.expected.clear();
    state.appliedEpoch = state.epoch;
    tab.open = true;
    persistImage(state, tab.runtime.getClient());
  }
  return tab.runtime.getClient();
}

export async function connectTab(
  state: SqlClientWebState,
  tabId: string
): Promise<SqlClient | null> {
  requireTab(state, tabId);
  if (!isTabConnected(state, tabId)) {
    requireBroker(state).handleMessage(tabId, {
      id: nextRpcId(state, 'connect'),
      dbName: HARNESS_DB_NAME,
      op: 'connect',
      payload: {},
    });
    await flushBroker();
  }
  return ensureOwnerClient(state);
}

export async function disconnectTab(
  state: SqlClientWebState,
  tabId: string
): Promise<void> {
  requireTab(state, tabId);
  requireBroker(state).handleMessage(tabId, {
    id: nextRpcId(state, 'disconnect'),
    dbName: HARNESS_DB_NAME,
    op: 'disconnect',
    payload: {},
  });
  await closeTabRuntime(state, tabId);
  await ensureOwnerClient(state);
}

export async function killTab(
  state: SqlClientWebState,
  tabId: string
): Promise<void> {
  const broker = requireBroker(state);
  broker.detachPort(tabId);
  await closeTabRuntime(state, tabId);
  broker.attachPort(tabPort(tabId));
  await ensureOwnerClient(state);
}
