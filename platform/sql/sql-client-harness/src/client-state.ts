import { ensureOwnerClient, ownerTabId } from './ownership';
import { readToyRow, readToyRows } from './toy-kv';
import { boardOf, type SqlClientWebSurface } from './types';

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

export function openOwnerCount(s: SqlClientWebSurface): number {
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

export function wipeCount(s: SqlClientWebSurface): number {
  return boardOf(s).wipes;
}
