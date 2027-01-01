import {
  asKeyword,
  joinKeywordSegments,
  type Keyword,
} from '@platform/keyword-shared/keyword';
import { deviceTransaction } from '@platform/kv-client/device-transaction';
import type { Kv } from '@platform/kv-shared/interface';
import type { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import type { liveSearchPreparation } from './live-search-preparation';
import {
  createSearchSlotClaims,
  type SearchOwner,
} from './search-activation-owner';
import type { useSearchWithdrawal } from './use-search-withdrawal';

type Withdrawal = MutationArgs<typeof stopFindingOpponentMutation>;
const pending = asKeyword('chess.multiplayer/withdrawal');

export type SearchDevice = {
  readonly kv: Kv;
  readonly prepare?: () => ReturnType<typeof liveSearchPreparation>;
  readonly mayStart?: () => boolean;
  readonly withdraw?: ReturnType<typeof useSearchWithdrawal>;
  readonly lifecycle?: Pick<AppLifecycle, 'subscribe'>;
  readonly actor: () => string;
  readonly device: () => string;
  readonly connected: () => boolean;
  readonly client: Pick<ReturnType<typeof useMutationClient>, 'mutate'>;
};

async function storageKey(actor: string, device: string): Promise<Keyword> {
  const hash = await hashControlToken(JSON.stringify([actor, device]));
  const suffix = joinKeywordSegments(
    `u${hash.slice(0, 32)}`,
    `u${hash.slice(32)}`
  );
  return asKeyword(`chess.multiplayer.${suffix}/pending-activation`);
}

async function read(kv: Kv, key: Keyword, actor: string) {
  const row = await kv.get(key);
  if (!row) return undefined;
  const parsed = await parseStandardSchema(
    stopFindingOpponentMutation.args,
    row[pending]
  );
  if (
    !parsed.ok ||
    !parsed.value.pendingFind ||
    opponentSearchId(actor, parsed.value.pendingFind) !== parsed.value.searchId
  )
    throw new Error('Could not verify the previous match request.');
  return parsed.value;
}

function searchOperations() {
  return {
    stops: new Map<Keyword, Promise<void>>(),
    tryClaim: createSearchSlotClaims(),
  };
}

const operations = new WeakMap<Kv, ReturnType<typeof searchOperations>>();

function operationsFor(kv: Kv) {
  let current = operations.get(kv);
  if (!current) {
    current = searchOperations();
    operations.set(kv, current);
  }
  return current;
}

function activationSlot(
  env: SearchDevice,
  key: Promise<Keyword>,
  actor: string,
  current: () => boolean
) {
  const { tryClaim, stops } = operationsFor(env.kv);
  let active: SearchOwner | undefined;
  async function arm(stop: Withdrawal, signal?: AbortSignal) {
    const at = await key;
    if (!stop.pendingFind || !current() || signal?.aborted)
      throw new Error('Search interrupted.');
    const owner = await tryClaim(at, env.lifecycle, signal);
    if (!owner)
      throw new Error('The previous match request is still being checked.');
    try {
      await deviceTransaction(env.kv, at, async (tx) => {
        if (await tx.get(at))
          throw new Error('The previous match request is still being checked.');
        owner.check();
        if (!current() || !env.connected())
          throw new Error('Search interrupted.');
        await tx.put(at, { [pending]: stop });
      });
      owner.check();
      active = owner;
      return owner.release;
    } catch (error) {
      owner.release();
      throw error;
    }
  }
  async function clear(id: string, owner = active) {
    const at = await key;
    const claim = owner ?? (await tryClaim(at, env.lifecycle));
    if (!claim) throw new Error('Search interrupted.');
    try {
      await deviceTransaction(env.kv, at, async (tx) => {
        const stop = await read(tx, at, actor);
        claim.check();
        if (stop?.pendingFind === id) await tx.zap(at);
      });
    } finally {
      if (!owner) claim.release();
    }
  }
  return { arm, clear, tryClaim, stops };
}

async function withdraw(
  env: SearchDevice,
  stop: Withdrawal,
  owner: SearchOwner,
  { immediate, current }: { immediate: boolean; current: () => boolean }
) {
  const send = async () => {
    if (immediate && stop.pendingFind && env.withdraw) {
      const target = { ...stop, pendingFind: stop.pendingFind };
      for (const timeoutMs of [1500, 2500, 4000]) {
        owner.check();
        if (!current() || !env.connected())
          throw new Error('Check your connection to cancel this search.');
        try {
          return await env.withdraw(target, owner.released, timeoutMs);
        } catch {
          owner.check();
        }
      }
      throw new Error('Could not confirm cancellation.');
    }
    return env.client.mutate(stopFindingOpponentMutation, stop);
  };
  const result = await Promise.race([send(), owner.released]);
  if (
    !result ||
    (!result.ok &&
      result.failures[0]?.code !== 'MULTIPLAYER_DEVICE_CONTROL_CHANGED')
  )
    throw new Error(
      'Could not confirm cancellation. Check your connection and try again.'
    );
}

export function searchActivationLog(env: SearchDevice) {
  const { kv } = env;
  const actor = env.actor();
  const device = env.device();
  const current = () =>
    actor.length > 0 &&
    device.length > 0 &&
    env.actor() === actor &&
    env.device() === device;
  const key = storageKey(actor, device);
  const slot = activationSlot(env, key, actor, current);
  const { stops } = slot;

  async function recoverSlot(at: Keyword, id: string, immediate: boolean) {
    const owner = await slot.tryClaim(at, env.lifecycle);
    if (!owner) return;
    try {
      const stop = await read(kv, at, actor);
      if (stop?.pendingFind !== id) return;
      owner.check();
      if (!current() || !env.connected())
        throw new Error('Check your connection to cancel this search.');
      await withdraw(env, stop, owner, { immediate, current });
      await slot.clear(stop.pendingFind, owner);
    } finally {
      owner.release();
    }
  }

  async function recover(only?: string) {
    const at = await key;
    const id = (await read(kv, at, actor))?.pendingFind;
    if (!id || (only !== undefined && id !== only)) return;
    const ongoing = stops.get(at);
    if (ongoing) {
      await ongoing;
      if ((await read(kv, at, actor))?.pendingFind !== id) return;
    }
    const work = recoverSlot(at, id, only !== undefined);
    stops.set(at, work);
    try {
      await work;
    } finally {
      if (stops.get(at) === work) stops.delete(at);
    }
  }

  async function unresolved(searchId: string) {
    return (await read(kv, await key, actor))?.searchId === searchId;
  }

  return {
    actor,
    current,
    arm: slot.arm,
    clear: (id: string) => slot.clear(id),
    recover,
    previous: async () => (await read(kv, await key, actor))?.searchId,
    unresolved,
  };
}
