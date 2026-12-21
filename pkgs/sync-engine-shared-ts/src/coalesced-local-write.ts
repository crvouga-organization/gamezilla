import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';

const COALESCED_LOCAL_WRITES = new WeakSet<object>();

export function markCoalescedLocalWrite(tx: object): void {
  const scope = getRequestReadScope(tx);
  if (scope !== undefined) COALESCED_LOCAL_WRITES.add(scope);
}

export function unmarkCoalescedLocalWrite(tx: object): void {
  const scope = getRequestReadScope(tx);
  if (scope !== undefined) COALESCED_LOCAL_WRITES.delete(scope);
}

export function isCoalescedLocalWrite(tx: object): boolean {
  const scope = getRequestReadScope(tx);
  return scope !== undefined && COALESCED_LOCAL_WRITES.has(scope);
}
