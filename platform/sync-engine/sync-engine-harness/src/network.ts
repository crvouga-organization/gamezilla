import type {
  Deliver,
  EndpointId,
  FlowKey,
  Network as KernelNetwork,
} from '@platform/test-runtime-shared/network-state';

import type { NetworkProfile } from './catalog';
import type { HarnessFaultOptions } from './faults';
import type { ClientTraffic, HarnessTraffic } from './traffic';
import { clientForHop } from './traffic';
import { createTrafficFaults, type HoldSource } from './traffic-faults';

export type SyncNetwork = {
  readonly isRegistered: (id: EndpointId) => boolean;
  readonly watchFaults: ReturnType<typeof createTrafficFaults>['watchFaults'];
  readonly setProfile: (
    nodeId: string,
    traffic: HarnessTraffic,
    profile?: NetworkProfile
  ) => void;
  readonly register: (id: EndpointId, deliver: Deliver) => void;
  readonly unregister: (id: EndpointId) => void;
  readonly send: (from: EndpointId, to: EndpointId, payload: unknown) => void;
  readonly partition: (a: EndpointId, b: EndpointId) => void;
  readonly restoreNetwork: (a: EndpointId, b: EndpointId) => void;
  readonly restoreAllNetwork: (healthy?: HarnessFaultOptions) => void;
  readonly setDefaultFaults: (faults: HarnessFaultOptions) => void;
  readonly faults: () => HarnessFaultOptions;
  readonly hold: (
    nodeId: string,
    traffic: HarnessTraffic,
    source?: HoldSource
  ) => void;
  readonly release: (nodeId: string, traffic: HarnessTraffic) => void;
  readonly setNodeFaults: (
    nodeId: string,
    traffic: HarnessTraffic,
    faults: HarnessFaultOptions
  ) => void;
  readonly clearNodeFaults: (nodeId?: string) => void;
  readonly clearNodeFaultsForTraffic: (
    nodeId: string,
    traffic: HarnessTraffic
  ) => void;
  readonly getNodeFaults: (
    nodeId: string,
    traffic: HarnessTraffic
  ) => HarnessFaultOptions | undefined;
  readonly isHeld: (nodeId: string, traffic: HarnessTraffic) => boolean;
  readonly isEdgePartitioned: (a: EndpointId, b: EndpointId) => boolean;
  readonly heldSummary: () => readonly string[];
};

function syncNetKey(nodeId: string, traffic: HarnessTraffic): FlowKey {
  return `${nodeId}\0${traffic}`;
}

export function toKernelFaults(f: HarnessFaultOptions) {
  return {
    latencyMeanMs: f.latencyMeanMs,
    latencyJitterMs: f.latencyJitterMs,
    dropProbability: f.dropProbability,
    duplicateProbability: f.packetReplayProbability,
    reorderWindowMs: f.reorderWindow,
    partitionProbability: f.partitionProbability,
    healProbability: f.healProbability,
  };
}

function fromKernelFaults(
  p: ReturnType<KernelNetwork['faults']>
): HarnessFaultOptions {
  return {
    latencyMeanMs: p.latencyMeanMs,
    latencyJitterMs: p.latencyJitterMs,
    dropProbability: p.dropProbability,
    packetReplayProbability: p.duplicateProbability,
    reorderWindow: p.reorderWindowMs,
    partitionProbability: p.partitionProbability,
    healProbability: p.healProbability,
  };
}

function resolveSendKey(
  kernel: KernelNetwork,
  overrides: Map<FlowKey, HarnessFaultOptions>,
  nodeId: string,
  traffic: ClientTraffic
): FlowKey {
  const specific = syncNetKey(nodeId, traffic);
  const all = syncNetKey(nodeId, 'all');
  if (kernel.isHeld(specific)) return specific;
  if (kernel.isHeld(all)) return all;
  if (overrides.has(specific)) return specific;
  if (overrides.has(all)) return all;
  return specific;
}

function isHeldTraffic(
  kernel: KernelNetwork,
  nodeId: string,
  traffic: HarnessTraffic
): boolean {
  if (traffic === 'all') {
    return (
      kernel.isHeld(syncNetKey(nodeId, 'all')) ||
      kernel.isHeld(syncNetKey(nodeId, 'live')) ||
      kernel.isHeld(syncNetKey(nodeId, 'sync'))
    );
  }
  return (
    kernel.isHeld(syncNetKey(nodeId, traffic)) ||
    kernel.isHeld(syncNetKey(nodeId, 'all'))
  );
}

function releaseTraffic(
  kernel: KernelNetwork,
  nodeId: string,
  traffic: HarnessTraffic
): void {
  if (traffic === 'all') {
    kernel.release(syncNetKey(nodeId, 'all'));
    kernel.release(syncNetKey(nodeId, 'live'));
    kernel.release(syncNetKey(nodeId, 'sync'));
    return;
  }
  kernel.release(syncNetKey(nodeId, traffic));
}

function clearNodeOverrides(
  kernel: KernelNetwork,
  overrides: Map<FlowKey, HarnessFaultOptions>,
  nodeId?: string
): void {
  if (nodeId === undefined) {
    overrides.clear();
    kernel.clearFaults();
    return;
  }
  for (const key of [...overrides.keys()]) {
    if (key.startsWith(`${nodeId}\0`)) {
      overrides.delete(key);
      kernel.clearFaults(key);
    }
  }
}

function endpoints(
  kernel: KernelNetwork,
  overrides: Map<FlowKey, HarnessFaultOptions>,
  monitor: ReturnType<typeof createTrafficFaults>
): Pick<SyncNetwork, 'isRegistered' | 'register' | 'unregister' | 'send'> {
  const registered = new Set<EndpointId>();
  return {
    send(from, to, payload) {
      const client = clientForHop(from, to);
      if (from === to || client === null) {
        kernel.send(from, to, payload);
        return;
      }
      const key = resolveSendKey(
        kernel,
        overrides,
        client.nodeId,
        client.traffic
      );
      monitor.send(from, to, payload, { ...client, key });
    },
    isRegistered: (id) => registered.has(id),
    register(id, deliver) {
      kernel.register(id, deliver);
      registered.add(id);
    },
    unregister(id) {
      kernel.unregister(id);
      registered.delete(id);
    },
  };
}

export function wrapHarnessNetwork(
  kernel: KernelNetwork,
  initialFaults?: HarnessFaultOptions
): SyncNetwork {
  if (initialFaults !== undefined) {
    kernel.setFaults(toKernelFaults(initialFaults));
  }
  const overrides = new Map<FlowKey, HarnessFaultOptions>();
  const monitor = createTrafficFaults(kernel, overrides, syncNetKey);
  function setNodeFaults(
    nodeId: string,
    traffic: HarnessTraffic,
    faults: HarnessFaultOptions
  ) {
    const key = syncNetKey(nodeId, traffic);
    overrides.set(key, faults);
    kernel.setFaults(toKernelFaults(faults), key);
  }

  return {
    watchFaults: monitor.watchFaults,
    ...endpoints(kernel, overrides, monitor),
    partition: (a, b) => kernel.partition(a, b),
    restoreNetwork: (a, b) => kernel.heal(a, b),
    restoreAllNetwork(healthy) {
      overrides.clear();
      kernel.restore(
        healthy === undefined ? kernel.faults() : toKernelFaults(healthy)
      );
    },
    setDefaultFaults(next) {
      kernel.setFaults(toKernelFaults(next));
    },
    faults: () => fromKernelFaults(kernel.faults()),
    hold: monitor.hold,
    release: (nodeId, traffic) => releaseTraffic(kernel, nodeId, traffic),
    setNodeFaults,
    setProfile(nodeId, traffic, profile) {
      setNodeFaults(nodeId, traffic, monitor.profile(nodeId, traffic, profile));
    },
    clearNodeFaults: (nodeId) => clearNodeOverrides(kernel, overrides, nodeId),
    clearNodeFaultsForTraffic(nodeId, traffic) {
      const key = syncNetKey(nodeId, traffic);
      overrides.delete(key);
      kernel.clearFaults(key);
    },
    getNodeFaults(nodeId, traffic) {
      return overrides.get(syncNetKey(nodeId, traffic));
    },
    isHeld: (nodeId, traffic) => isHeldTraffic(kernel, nodeId, traffic),
    isEdgePartitioned: (a, b) => kernel.isPartitioned(a, b),
    heldSummary() {
      return kernel
        .held()
        .map((k: string) => k.replace('\0', ':'))
        .sort();
    },
  };
}
