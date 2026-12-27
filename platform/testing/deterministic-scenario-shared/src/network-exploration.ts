import type {
  NetworkDecision,
  NetworkPick,
} from '@platform/test-runtime-shared/decisions';
import type { NetworkFaults } from '@platform/test-runtime-shared/network-state';
import type { ScenarioOutcome } from './outcome';
import type { Scenario } from './scenario';
import type { ScenarioTarget } from './target';

export type DeliveryChange = {
  readonly kind: 'delivery';
  readonly at: number;
  readonly message: number;
  readonly group: string;
  readonly pick: NetworkPick;
};

function deliveryDelays(profile: NetworkFaults, cut: boolean) {
  const delays: number[][] = [];
  const {
    latencyMeanMs: mean,
    latencyJitterMs: jitter,
    reorderWindowMs,
  } = profile;
  const late = mean + Math.max(0, Math.ceil(jitter) - 1) + reorderWindowMs;
  if (profile.duplicateProbability > 0) {
    delays.push([mean, mean]);
    if (late > mean) delays.push([mean, late]);
  }
  if (profile.duplicateProbability < 1) {
    if (cut) delays.push([mean]);
    if (late > 0) delays.push([late]);
  }
  return delays;
}

function alternatives(
  profile: NetworkFaults,
  cut: boolean
): readonly NetworkDecision[] {
  const choices: NetworkDecision[] = [];
  if (cut && profile.healProbability === 0) return [];
  if (!cut && profile.partitionProbability > 0)
    choices.push({ deliveries: [], partition: 'cut' });
  if (profile.partitionProbability === 1) return choices;
  const add = (deliveries: readonly number[]) =>
    choices.push(cut ? { deliveries, partition: 'healed' } : { deliveries });
  if (profile.dropProbability > 0) add([]);
  if (profile.dropProbability === 1) return choices;
  for (const delays of deliveryDelays(profile, cut)) add(delays);
  return choices;
}

function sameMessage(a: NetworkPick, b: NetworkPick): boolean {
  return a.link === b.link && a.nth === b.nth;
}

function sameDelivery(a: NetworkDecision, b: NetworkDecision): boolean {
  return (
    a.partition === b.partition &&
    a.deliveries.length === b.deliveries.length &&
    a.deliveries.every((ms, i) => ms === b.deliveries[i])
  );
}

function ordinary(decision: NetworkDecision, latency: number | null): boolean {
  if (decision.partition !== undefined) return false;
  return latency === null
    ? decision.deliveries.length === 0
    : decision.deliveries.length === 1 && decision.deliveries[0] === latency;
}

export function delivered(
  outcome: ScenarioOutcome,
  base: Scenario,
  { at, pick, message }: DeliveryChange
): boolean {
  const span = outcome.timeline[at]?.messages;
  if (!span || message < span.from || message >= span.to) return false;
  const send = outcome.decisions.sent[message];
  return (
    outcome.scenario.steps[at] === base.steps[at] &&
    send !== undefined &&
    send.link === pick.link &&
    send.nth === pick.nth &&
    !ordinary(pick, send.latencyMs) &&
    sameDelivery(send.decision, pick)
  );
}

function wireChoices(profiles: readonly NetworkFaults[], cut: boolean) {
  const choices = profiles.flatMap((profile) => alternatives(profile, cut));
  return new Map(choices.map((choice) => [JSON.stringify(choice), choice]));
}

function* sendsDuringWork(base: ScenarioOutcome) {
  for (const { messages, step: at } of base.timeline) {
    for (let index = messages.from; index < messages.to; index++) {
      const send = base.decisions.sent[index];
      if (send) yield { send, at, index };
    }
  }
}

export function deliveryChanges(
  target: ScenarioTarget,
  base: ScenarioOutcome
): DeliveryChange[] {
  if (target.gaps[base.scenario.fidelity]?.network != null) return [];
  const profiles = Object.values(target.networks).flat();
  if (!profiles.length) return [];
  const up = wireChoices(profiles, false);
  const cut = wireChoices(profiles, true);
  const changes: DeliveryChange[] = [];
  for (const { send, at, index } of sendsDuringWork(base)) {
    const { link, nth, latencyMs: latency } = send;
    for (const [key, decision] of latency === null ? cut : up) {
      if (ordinary(decision, latency)) continue;
      if (sameDelivery(send.decision, decision)) continue;
      const pick = { link, nth, ...decision };
      changes.push({
        kind: 'delivery',
        at,
        message: index,
        group: 'wire:' + key,
        pick,
      });
    }
  }
  return changes;
}

export function changeDelivery(base: Scenario, pick: NetworkPick): Scenario {
  const network = base.decisions?.network;
  const others = (network?.picks ?? []).filter((p) => !sameMessage(p, pick));
  return {
    ...base,
    decisions: {
      ...base.decisions,
      network: {
        rest: network?.rest ?? 'seeded',
        picks: [...others, pick],
      },
    },
  };
}
