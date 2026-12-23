import type { BrokerTimers, DbSlot } from './broker-core';
import type { BrokerTxTracker } from './broker-tx-tracker';
import type { BrokerToTabMessage, RpcResponse } from './rpc';

const FORCE_RELEASE_OWNER_WAIT_MS = 4_000;

export type ForceReleaseWait = {
  readonly askedOwners: ReadonlyMap<string, string>;
  readonly requesterPortId: string | null;
  readonly responseId: string | null;
  readonly pendingOwnerIds: Set<string>;
  readonly releaseIds: Set<string>;
  timerId: unknown | null;
};

export type ForceReleaseHost = {
  readonly slots: Map<string, DbSlot>;
  readonly connectChains: Map<string, Promise<DbSlot>>;
  readonly timers: BrokerTimers;
  readonly txTracker: BrokerTxTracker;
  forceReleaseWait: ForceReleaseWait | null;
  readonly post: (portId: string, message: BrokerToTabMessage) => void;
  readonly rejectAllRoutes: (reason: string) => void;
};

function forgetReleasedSlots(
  host: ForceReleaseHost,
  { askedOwners }: ForceReleaseWait
): void {
  for (const [dbName, slot] of [...host.slots]) {
    const tookOver =
      slot.ownerPortId !== null && slot.ownerPortId !== askedOwners.get(dbName);
    if (tookOver) continue;
    if (slot.closeTimerId !== null) {
      host.timers.clearTimeout(slot.closeTimerId);
      slot.closeTimerId = null;
    }
    host.slots.delete(dbName);
    host.connectChains.delete(dbName);
    host.txTracker.clearDb(dbName);
  }
}

export function finishForceRelease(host: ForceReleaseHost): void {
  const wait = host.forceReleaseWait;
  if (wait === null) return;
  if (wait.timerId !== null) {
    host.timers.clearTimeout(wait.timerId);
  }
  host.forceReleaseWait = null;
  forgetReleasedSlots(host, wait);
  if (wait.requesterPortId !== null && wait.responseId !== null) {
    host.post(wait.requesterPortId, {
      id: wait.responseId,
      ok: true,
      result: null,
    });
  }
}

export function stopWaitingForOwner(
  host: ForceReleaseHost,
  ownerPortId: string
): void {
  const wait = host.forceReleaseWait;
  if (wait === null || !wait.pendingOwnerIds.delete(ownerPortId)) return;
  if (wait.pendingOwnerIds.size === 0) finishForceRelease(host);
}

export function consumeForceReleaseAck(
  host: ForceReleaseHost,
  portId: string,
  response: RpcResponse
): boolean {
  const wait = host.forceReleaseWait;
  if (
    wait === null ||
    !wait.releaseIds.has(response.id) ||
    !wait.pendingOwnerIds.has(portId)
  ) {
    return false;
  }
  stopWaitingForOwner(host, portId);
  return true;
}

export function beginForceRelease(
  host: ForceReleaseHost,
  requesterPortId: string | null,
  responseId: string | null
): void {
  if (host.forceReleaseWait !== null) {
    finishForceRelease(host);
  }

  const owners: { readonly portId: string; readonly dbName: string }[] = [];
  for (const [dbName, slot] of host.slots) {
    if (slot.closeTimerId !== null) {
      host.timers.clearTimeout(slot.closeTimerId);
      slot.closeTimerId = null;
    }
    if (slot.ownerPortId !== null) {
      owners.push({ portId: slot.ownerPortId, dbName });
    }
  }

  host.rejectAllRoutes('Database ownership force-released');

  if (owners.length === 0) {
    host.forceReleaseWait = {
      askedOwners: new Map(),
      requesterPortId,
      responseId,
      pendingOwnerIds: new Set(),
      releaseIds: new Set(),
      timerId: null,
    };
    finishForceRelease(host);
    return;
  }

  const pendingOwnerIds = new Set(owners.map((o) => o.portId));
  const releaseIds = new Set(owners.map((o) => `release_${o.dbName}`));
  const wait: ForceReleaseWait = {
    askedOwners: new Map(owners.map((o) => [o.dbName, o.portId])),
    requesterPortId,
    responseId,
    pendingOwnerIds,
    releaseIds,
    timerId: null,
  };
  host.forceReleaseWait = wait;
  wait.timerId = host.timers.setTimeout(() => {
    finishForceRelease(host);
  }, FORCE_RELEASE_OWNER_WAIT_MS);

  for (const owner of owners) {
    host.post(owner.portId, {
      id: `release_${owner.dbName}`,
      dbName: owner.dbName,
      op: 'releaseOwner',
      payload: {},
    });
  }
}
