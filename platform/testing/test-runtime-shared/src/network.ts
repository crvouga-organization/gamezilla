import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import type { Decisions } from './decisions';
import { createDecisions } from './decisions';
import { networkSend, releaseHeldKey } from './network-send';
import type { Network, NetworkFaults, NetworkState } from './network-state';
import {
  effectiveFaults,
  isPartitioned,
  RELIABLE_NETWORK,
  setPartition,
  validateFaults,
  validatePartialFaults,
} from './network-state';
import type { Scheduler } from './scheduler';
import type { TraceRecorder } from './trace';

export type CreateNetworkArgs = {
  readonly scheduler: Scheduler;
  readonly rng: SeededRng;
  readonly faults?: NetworkFaults;
  readonly decisions?: Decisions;
  readonly trace?: TraceRecorder;
};

function createNetworkState(args: CreateNetworkArgs): NetworkState {
  const defaults: NetworkFaults = {
    ...(args.faults ?? RELIABLE_NETWORK),
  };
  validateFaults(defaults, 'defaults');
  return {
    scheduler: args.scheduler,
    rng: args.rng,
    decisions: args.decisions ?? createDecisions(),
    trace: args.trace,
    endpoints: new Map(),
    partitioned: new Set(),
    heldKeys: new Set(),
    holdQueues: new Map(),
    overrides: new Map(),
    lost: new Map(),
    defaults,
    restored: false,
    nextMessageId: 0,
    inFlight: 0,
  };
}

function endpointApi(
  state: NetworkState
): Pick<
  Network,
  'register' | 'unregister' | 'send' | 'inFlight' | 'lostSinceRegistered'
> {
  return {
    register(id, deliver) {
      state.endpoints.set(id, deliver);
      state.lost.delete(id);
    },
    unregister(id) {
      state.endpoints.delete(id);
    },
    send(from, to, payload, opts) {
      networkSend({
        state,
        from,
        to,
        payload,
        ...(opts !== undefined ? { opts } : {}),
      });
    },
    inFlight() {
      return state.inFlight;
    },
    lostSinceRegistered(id) {
      return state.lost.get(id) ?? 0;
    },
  };
}

function partitionApi(
  state: NetworkState
): Pick<
  Network,
  'partition' | 'heal' | 'healAll' | 'isPartitioned' | 'partitions'
> {
  return {
    partition(a, b) {
      setPartition(state, a, b, 'cut');
    },
    heal(a, b) {
      setPartition(state, a, b, 'healed');
    },
    healAll() {
      state.partitioned.clear();
    },
    isPartitioned(a, b) {
      return isPartitioned(state, a, b);
    },
    partitions() {
      const out: (readonly [string, string])[] = [];
      for (const key of [...state.partitioned].sort()) {
        const [a, b] = key.split('\0');
        if (a !== undefined && b !== undefined) out.push([a, b]);
      }
      return out;
    },
  };
}

function holdApi(
  state: NetworkState
): Pick<Network, 'hold' | 'release' | 'releaseAll' | 'isHeld' | 'held'> {
  return {
    hold(key) {
      state.heldKeys.add(key);
    },
    release(key) {
      releaseHeldKey(state, key);
    },
    releaseAll() {
      for (const key of [...state.heldKeys]) releaseHeldKey(state, key);
    },
    isHeld(key) {
      return state.heldKeys.has(key);
    },
    held() {
      return [...state.heldKeys].sort();
    },
  };
}

function faultApi(
  state: NetworkState
): Pick<Network, 'faults' | 'setFaults' | 'clearFaults'> {
  return {
    faults(key) {
      if (key === undefined) return { ...state.defaults };
      return effectiveFaults(state, key);
    },
    setFaults(partial, key) {
      if (key === undefined) {
        validateFaults({ ...state.defaults, ...partial }, 'defaults');
        state.defaults = { ...state.defaults, ...partial };
        return;
      }
      validatePartialFaults(partial, `key:${key}`);
      const prev = state.overrides.get(key) ?? {};
      state.overrides.set(key, { ...prev, ...partial });
    },
    clearFaults(key) {
      if (key === undefined) state.overrides.clear();
      else state.overrides.delete(key);
    },
  };
}

function buildNetworkApi(state: NetworkState): Network {
  const network = {
    ...endpointApi(state),
    ...partitionApi(state),
    ...holdApi(state),
    ...faultApi(state),
  };
  return {
    ...network,
    restore(healthy) {
      network.releaseAll();
      network.healAll();
      network.clearFaults();
      network.setFaults(healthy);
      state.restored = true;
    },
  };
}

export function createNetwork(args: CreateNetworkArgs): Network {
  return buildNetworkApi(createNetworkState(args));
}
