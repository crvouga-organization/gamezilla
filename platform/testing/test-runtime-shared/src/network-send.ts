import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import type { NetworkDecision } from './decisions';
import type {
  EndpointId,
  FlowKey,
  NetworkFaults,
  NetworkState,
} from './network-state';
import {
  allocMessageId,
  effectiveFaults,
  isPartitioned,
  sampleLatencyMs,
  setPartition,
} from './network-state';

type MessageArgs = {
  readonly from: EndpointId;
  readonly to: EndpointId;
  readonly payload: unknown;
  readonly messageId: number;
};

function deliverCallback(
  state: NetworkState,
  args: MessageArgs
): () => Promise<void> {
  const { from, to, payload, messageId } = args;
  return async () => {
    try {
      if (isPartitioned(state, from, to)) {
        state.trace?.record({
          type: 'network',
          op: 'drop.partition',
          from,
          to,
          detail: messageId,
        });
        return;
      }
      const dest = state.endpoints.get(to);
      if (dest === undefined) {
        state.trace?.record({
          type: 'network',
          op: 'drop.unregistered',
          from,
          to,
          detail: messageId,
        });
        return;
      }
      await dest(payload);
      state.trace?.record({
        type: 'network',
        op: 'deliver',
        from,
        to,
        detail: messageId,
      });
    } finally {
      state.inFlight = Math.max(0, state.inFlight - 1);
    }
  };
}

function deliverAfter(
  state: NetworkState,
  args: MessageArgs,
  delayMs: number
): void {
  state.inFlight += 1;
  state.scheduler.scheduleAt(
    state.scheduler.clock.now() + delayMs,
    deliverCallback(state, args),
    'network.deliver',
    args.to
  );
}

function sampleDelayMs(rng: SeededRng, faults: NetworkFaults): number {
  const delay = sampleLatencyMs(faults, rng);
  const extra =
    faults.reorderWindowMs > 0 ? rng.int(faults.reorderWindowMs + 1) : 0;
  return delay + extra;
}

function sendLocal(
  state: NetworkState,
  to: EndpointId,
  payload: unknown
): void {
  if (!state.endpoints.has(to)) return;
  const messageId = allocMessageId(state);
  state.trace?.record({
    type: 'network',
    op: 'send',
    from: to,
    to,
    detail: messageId,
  });
  deliverAfter(state, { from: to, to, payload, messageId }, 0);
}

function enqueueHeld(
  state: NetworkState,
  args: {
    readonly from: EndpointId;
    readonly to: EndpointId;
    readonly payload: unknown;
    readonly key: FlowKey;
  }
): void {
  const messageId = allocMessageId(state);
  const q = state.holdQueues.get(args.key) ?? [];
  q.push({
    from: args.from,
    to: args.to,
    payload: args.payload,
    messageId,
  });
  state.holdQueues.set(args.key, q);
  state.trace?.record({
    type: 'network',
    op: 'send',
    from: args.from,
    to: args.to,
    detail: { key: args.key, messageId },
  });
  state.trace?.record({
    type: 'network',
    op: 'hold.enqueue',
    from: args.from,
    to: args.to,
    detail: { key: args.key, messageId },
  });
}

function sampleDeliveries(
  rng: SeededRng,
  faults: NetworkFaults
): readonly number[] {
  if (faults.dropProbability > 0 && rng.bool(faults.dropProbability)) return [];
  const first = sampleDelayMs(rng, faults);
  const duplicated =
    faults.duplicateProbability > 0 && rng.bool(faults.duplicateProbability);
  return duplicated ? [first, sampleDelayMs(rng, faults)] : [first];
}

function sampleDecision(
  rng: SeededRng,
  faults: NetworkFaults,
  link: 'up' | 'cut'
): NetworkDecision {
  const healed =
    link === 'cut' &&
    faults.healProbability > 0 &&
    rng.bool(faults.healProbability);
  if (link === 'cut' && !healed) return { deliveries: [] };
  if (faults.partitionProbability > 0 && rng.bool(faults.partitionProbability))
    return { deliveries: [], partition: 'cut' };
  const deliveries = sampleDeliveries(rng, faults);
  return healed ? { deliveries, partition: 'healed' } : { deliveries };
}

function allowedBy(
  faults: NetworkFaults,
  { deliveries, partition }: NetworkDecision
): boolean {
  if (partition === 'cut') return faults.partitionProbability > 0;
  if (partition === 'healed') return faults.healProbability > 0;
  if (deliveries.length === 0) return faults.dropProbability > 0;
  return deliveries.length === 1 || faults.duplicateProbability > 0;
}

function recordDrop(
  state: NetworkState,
  from: EndpointId,
  to: EndpointId
): void {
  const cut = isPartitioned(state, from, to);
  state.trace?.record({
    type: 'network',
    op: cut ? 'drop.partition' : 'drop.loss',
    from,
    to,
  });
  if (cut) return;
  for (const id of [from, to])
    state.lost.set(id, (state.lost.get(id) ?? 0) + 1);
}

function recordSend(
  state: NetworkState,
  args: MessageArgs,
  key: FlowKey | undefined
): void {
  const { from, to, messageId } = args;
  state.trace?.record({
    type: 'network',
    op: 'send',
    from,
    to,
    detail: key !== undefined ? { key, messageId } : messageId,
  });
}

export function networkSend(args: {
  readonly state: NetworkState;
  readonly from: EndpointId;
  readonly to: EndpointId;
  readonly payload: unknown;
  readonly opts?: { readonly key?: FlowKey };
}): void {
  const { state, from, to, payload, opts } = args;
  const key = opts?.key;
  const faults = effectiveFaults(state, key);

  if (from === to) {
    sendLocal(state, to, payload);
    return;
  }
  if (key !== undefined && state.heldKeys.has(key)) {
    enqueueHeld(state, { from, to, payload, key });
    return;
  }
  const link = isPartitioned(state, from, to) ? 'cut' : 'up';
  const decision = state.decisions.deliver(
    `${from}>${to}`,
    link === 'cut' ? [] : [faults.latencyMeanMs],
    () => sampleDecision(state.rng, faults, link),
    (pinned) => !state.restored || allowedBy(faults, pinned)
  );
  if (decision.partition !== undefined)
    setPartition(state, from, to, decision.partition === 'cut');
  if (decision.deliveries.length === 0) {
    recordDrop(state, from, to);
    return;
  }
  const message = { from, to, payload, messageId: allocMessageId(state) };
  recordSend(state, message, key);
  for (const delayMs of decision.deliveries)
    deliverAfter(state, message, delayMs);
}

export function releaseHeldKey(state: NetworkState, key: FlowKey): void {
  state.heldKeys.delete(key);
  const q = state.holdQueues.get(key);
  state.holdQueues.delete(key);
  if (q === undefined) return;
  for (const message of q) {
    state.trace?.record({
      type: 'network',
      op: 'hold.release',
      from: message.from,
      to: message.to,
      detail: { key, messageId: message.messageId },
    });
    deliverAfter(state, message, 0);
  }
}
