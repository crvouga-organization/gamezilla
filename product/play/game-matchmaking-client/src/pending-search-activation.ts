import {
  asKeyword,
  joinKeywordSegments,
  type Keyword,
} from '@platform/keyword-shared/keyword';
import type { Kv } from '@platform/kv-shared/interface';
import type { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

type Withdrawal = MutationArgs<typeof stopFindingOpponentMutation>;
const pending = asKeyword('chess.multiplayer/withdrawal');

export type SearchDevice = {
  readonly kv: Kv;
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

type Active = {
  readonly id: string;
  readonly signal?: AbortSignal | undefined;
};
const active = new WeakMap<Kv, Map<Keyword, Active>>();
const recovering = new WeakMap<Kv, Map<Keyword, Promise<void>>>();

function forDevice<T>(entries: WeakMap<Kv, Map<Keyword, T>>, kv: Kv) {
  let current = entries.get(kv);
  if (!current) {
    current = new Map();
    entries.set(kv, current);
  }
  return current;
}

function prepareActivation(
  kv: Kv,
  key: Promise<Keyword>,
  current: () => boolean
) {
  const live = forDevice(active, kv);
  return async function arm(stop: Withdrawal, signal?: AbortSignal) {
    const id = stop.pendingFind;
    const at = await key;
    if (!id || !current() || signal?.aborted || live.has(at))
      throw new Error('Search interrupted.');
    live.set(at, { id, signal });
    try {
      await kv.tx(async (tx) => {
        if (await tx.get(at))
          throw new Error('The previous match request is still being checked.');
        await tx.put(at, { [pending]: stop });
      });
    } catch (error) {
      live.delete(at);
      throw error;
    }
    return () => {
      if (live.get(at)?.id === id) live.delete(at);
    };
  };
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
  const live = forDevice(active, kv);
  const stops = forDevice(recovering, kv);

  const clear = async (id: string) => {
    const at = await key;
    await kv.tx(async (tx) => {
      if ((await read(tx, at, actor))?.pendingFind === id) await tx.zap(at);
    });
  };

  const arm = prepareActivation(kv, key, current);
  async function withdraw(at: Keyword, only?: string) {
    const stop = await read(kv, at, actor);
    if (!stop?.pendingFind || (only && only !== stop.pendingFind)) return;
    const hot = live.get(at);
    if (hot?.id === stop.pendingFind && !hot.signal?.aborted) return;
    if (!current() || !env.connected())
      throw new Error('Check your connection to cancel this search.');
    const result = await env.client.mutate(stopFindingOpponentMutation, stop);
    if (
      !result.ok &&
      result.failures[0]?.code !== 'MULTIPLAYER_DEVICE_CONTROL_CHANGED'
    )
      throw new Error(
        'Could not confirm cancellation. Check your connection and try again.'
      );
    await clear(stop.pendingFind);
  }

  async function recover(only?: string) {
    const at = await key;
    const ongoing = stops.get(at);
    if (ongoing) {
      await ongoing;
      if (!only) return;
    }
    const work = withdraw(at, only);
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

  return { actor, current, arm, clear, recover, unresolved };
}
