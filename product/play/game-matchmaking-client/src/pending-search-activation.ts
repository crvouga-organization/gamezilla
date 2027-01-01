import { assert } from '@platform/assert-shared/singleton';
import {
  asKeyword,
  joinKeywordSegments,
  type Keyword,
} from '@platform/keyword-shared/keyword';
import { deviceTransaction } from '@platform/kv-client/device-transaction';
import type { Kv } from '@platform/kv-shared/interface';
import type { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  type MutationArgs,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import type { liveSearchPreparation } from './live-search-preparation';
import {
  createSearchSlotClaims,
  type SearchClaimTimers,
  type SearchOwner,
} from './search-activation-owner';
import type { useSearchWithdrawal } from './use-search-withdrawal';

type Withdrawal = MutationArgs<typeof stopFindingOpponentMutation>;
type Ticket = Withdrawal & { readonly pendingFind: string };
const pending = asKeyword('chess.multiplayer/withdrawal');
const UNCONFIRMED =
  'Could not confirm cancellation. Check your connection and try again.';

export class UnconfirmedWithdrawal extends Error {
  readonly pendingFind: string;

  constructor(pendingFind: string) {
    assert.nonEmptyString(pendingFind, 'a withdrawal must target a search');
    super(UNCONFIRMED);
    this.pendingFind = pendingFind;
  }
}

export type SearchDevice = {
  readonly kv: Kv;
  readonly prepare?: () => ReturnType<typeof liveSearchPreparation>;
  readonly mayStart?: () => boolean;
  readonly withdraw?: ReturnType<typeof useSearchWithdrawal>;
  readonly lifecycle?: Pick<AppLifecycle, 'subscribe'>;
  readonly timers?: SearchClaimTimers;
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

async function read(
  kv: Kv,
  key: Keyword,
  actor: string
): Promise<Ticket | undefined> {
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
  return { ...parsed.value, pendingFind: parsed.value.pendingFind };
}

function sameTicket(current: Ticket, target: Ticket) {
  return (
    current.pendingFind === target.pendingFind &&
    current.requestId === target.requestId
  );
}

type StopOutcome = 'withdrawn' | 'unconfirmed' | MutationError;

type PendingStop = {
  readonly ticket: Ticket;
  readonly immediate: boolean;
  readonly work: Promise<StopOutcome>;
};

function searchOperations() {
  return {
    stops: new Map<Keyword, PendingStop>(),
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
  return { arm, clear, tryClaim, stops, actor, current, env };
}

async function withdraw(
  env: SearchDevice,
  stop: Ticket,
  owner: SearchOwner,
  { immediate, current }: { immediate: boolean; current: () => boolean }
) {
  const send = async () => {
    if (immediate && env.withdraw) {
      for (const timeoutMs of [1500, 2500, 4000]) {
        owner.check();
        if (!current() || !env.connected())
          throw new Error('Check your connection to cancel this search.');
        try {
          return await env.withdraw(stop, owner.released, timeoutMs);
        } catch {
          owner.check();
        }
      }
      throw new UnconfirmedWithdrawal(stop.pendingFind);
    }
    return env.client.mutate(stopFindingOpponentMutation, stop);
  };
  const result = await Promise.race([send(), owner.released]);
  if (result?.ok) return;
  const failure = result?.failures[0];
  if (failure?.code === 'MULTIPLAYER_DEVICE_CONTROL_CHANGED')
    return new MutationError(failure.code, failure.message, failure.meta);
  throw new Error(UNCONFIRMED);
}

async function recoverSlot(
  slot: ReturnType<typeof activationSlot>,
  at: Keyword,
  ticket: Ticket,
  immediate: boolean
): Promise<StopOutcome> {
  const { env, actor, current } = slot;
  const owner = await slot.tryClaim(
    at,
    env.lifecycle,
    undefined,
    immediate ? env.timers : undefined
  );
  if (!owner) {
    if (immediate) throw new UnconfirmedWithdrawal(ticket.pendingFind);
    return 'unconfirmed';
  }
  try {
    const stored = await read(env.kv, at, actor);
    owner.check();
    if (!stored || !sameTicket(stored, ticket)) return 'unconfirmed';
    if (!current() || !env.connected())
      throw new Error('Check your connection to cancel this search.');
    const failure = await withdraw(env, stored, owner, { immediate, current });
    await slot.clear(stored.pendingFind, owner);
    return failure ?? 'withdrawn';
  } finally {
    owner.release();
  }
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

  async function settle(only?: string) {
    const at = await key;
    const ticket = await read(kv, at, actor);
    if (!ticket || (only !== undefined && ticket.pendingFind !== only)) return;
    const immediate = only !== undefined;
    const prior = stops.get(at);
    const ongoing =
      prior && sameTicket(prior.ticket, ticket) ? prior : undefined;
    if (ongoing && (!immediate || ongoing.immediate)) return ongoing.work;
    const work = recoverSlot(slot, at, ticket, immediate).then((outcome) =>
      outcome === 'unconfirmed' && ongoing ? ongoing.work : outcome
    );
    stops.set(at, { ticket, immediate, work });
    try {
      return await work;
    } finally {
      if (stops.get(at)?.work === work) stops.delete(at);
    }
  }

  async function recover(only?: string) {
    await settle(only);
  }

  async function cancel(id: string) {
    const outcome = await settle(id);
    if (outcome === 'unconfirmed') throw new UnconfirmedWithdrawal(id);
    if (outcome instanceof MutationError) throw outcome;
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
    cancel,
    previous: async () => (await read(kv, await key, actor))?.searchId,
    unresolved,
  };
}
