import {
  type DecisionLog,
  NO_DECISIONS,
} from '@platform/test-runtime-shared/decisions';
import {
  createFaultRecorder,
  type FaultRecorder,
  type FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
import type {
  FlowKey,
  Network,
} from '@platform/test-runtime-shared/network-state';
import { NETWORK_PROFILES, type NetworkProfile } from './catalog';
import type { HarnessFaultOptions } from './faults';
import type { ClientTraffic, HarnessTraffic } from './traffic';

export type HoldSource = 'freeze' | 'pauseNetwork';

type Flow = { readonly nodeId: string; readonly traffic: ClientTraffic };
type NetKey = (nodeId: string, traffic: HarnessTraffic) => FlowKey;
type Overrides = ReadonlyMap<FlowKey, HarnessFaultOptions>;
type Profile = { readonly args: string[]; readonly name: NetworkProfile };

function fitsProfile(delays: readonly number[], profile: HarnessFaultOptions) {
  const { latencyMeanMs, latencyJitterMs, reorderWindow } = profile;
  const min = Math.max(0, latencyMeanMs - latencyJitterMs);
  const max = latencyMeanMs + Math.max(0, latencyJitterMs - 1) + reorderWindow;
  return delays.every((ms) => Number.isInteger(ms) && ms >= min && ms <= max);
}

function sendChanged(
  log: DecisionLog,
  before: number,
  profile: HarnessFaultOptions
): boolean {
  const pick = log.network[before];
  if (pick === undefined) return profile.latencyMeanMs > 0;
  const { deliveries, partition } = pick;
  if (partition !== undefined)
    return (
      partition === 'cut' &&
      deliveries.length === 0 &&
      profile.partitionProbability > 0
    );
  if (deliveries.length === 0) return profile.dropProbability > 0;
  if (!fitsProfile(deliveries, profile)) return false;
  if (deliveries.length === 1) return deliveries[0] !== 0;
  return deliveries.length === 2 && profile.packetReplayProbability > 0;
}

function offerProfiles(
  recorder: FaultRecorder,
  flow: Flow,
  specific: boolean,
  active: Profile | undefined
) {
  const { nodeId, traffic } = flow;
  for (const name of Object.keys(NETWORK_PROFILES)) {
    if (name === active?.name) continue;
    recorder.visit('setFaults', [nodeId, traffic, name], false);
    if (!specific) recorder.visit('setFaults', [nodeId, 'all', name], false);
  }
}

function offerHolds(recorder: FaultRecorder, { nodeId, traffic }: Flow) {
  if (traffic === 'sync') recorder.visit('freeze', [nodeId], false);
  recorder.visit('pauseNetwork', [nodeId, traffic], false);
  recorder.visit('pauseNetwork', [nodeId, 'all'], false);
}

function createHolds(network: Network, keyOf: NetKey, recorder: FaultRecorder) {
  const sources = new Map<FlowKey, HoldSource>();
  return {
    hold(nodeId: string, traffic: HarnessTraffic, source?: HoldSource) {
      const key = keyOf(nodeId, traffic);
      if (network.isHeld(key)) return;
      network.hold(key);
      if (source === undefined) sources.delete(key);
      else sources.set(key, source);
    },
    held({ nodeId, traffic }: Flow, key: FlowKey) {
      const source = sources.get(key);
      if (source === undefined) return;
      const scope = key === keyOf(nodeId, 'all') ? 'all' : traffic;
      recorder.visit(
        source,
        source === 'freeze' ? [nodeId] : [nodeId, scope],
        true
      );
    },
  };
}

function watchTraffic(recorder: FaultRecorder): () => FaultSites {
  const finish = recorder.watch('freeze', 'pauseNetwork', 'setFaults');
  return () => {
    const sites = finish();
    return {
      ...sites,
      setFaults: (sites['setFaults'] ?? []).map((site) =>
        site.fired ? site : { ...site, seededNetwork: true }
      ),
    };
  };
}

export function createTrafficFaults(
  network: Network,
  overrides: Overrides,
  keyOf: NetKey
) {
  const recorder = createFaultRecorder();
  const holds = createHolds(network, keyOf, recorder);
  const profiles = new WeakMap<HarnessFaultOptions, Profile>();
  let devices: readonly string[] = [];
  let canSet = false;
  let decisions = () => NO_DECISIONS;
  return {
    watchFaults(live: readonly string[], log: () => DecisionLog) {
      devices = live;
      canSet = live.some((id) => !overrides.has(keyOf(id, 'sync')));
      decisions = log;
      return watchTraffic(recorder);
    },
    hold: holds.hold,
    profile(nodeId: string, traffic: HarnessTraffic, profile?: NetworkProfile) {
      const name = profile ?? 'mild';
      const args =
        profile === undefined ? [nodeId, traffic] : [nodeId, traffic, profile];
      const faults = { ...NETWORK_PROFILES[name] };
      profiles.set(faults, { args, name });
      return faults;
    },
    send(
      from: string,
      to: string,
      payload: unknown,
      flow: Flow & { key: FlowKey }
    ) {
      const { key } = flow;
      const send = () => network.send(from, to, payload, { key });
      if (!recorder.active() || !devices.includes(flow.nodeId)) return send();
      if (network.isHeld(key)) {
        send();
        return holds.held(flow, key);
      }
      offerHolds(recorder, flow);
      if (network.isPartitioned(from, to)) return send();
      const faults = overrides.get(key);
      const profile = faults && profiles.get(faults);
      if (canSet)
        offerProfiles(
          recorder,
          flow,
          overrides.has(keyOf(flow.nodeId, flow.traffic)),
          profile
        );
      if (!profile) return send();
      const before = decisions().network.length;
      send();
      if (sendChanged(decisions(), before, NETWORK_PROFILES[profile.name]))
        recorder.visit('setFaults', profile.args, true);
    },
  };
}
