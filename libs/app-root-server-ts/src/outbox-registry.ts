import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { createMonotonicCheckpoint } from '@pkgs/sync-engine-shared-ts/commit-checkpoint';
import type { TopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';

type ActiveRegistry = {
  readonly set: (next: OutboxConsumerRegistry) => void;
  readonly get: () => OutboxConsumerRegistry | null;
};

function createActiveRegistry(): ActiveRegistry {
  let current: OutboxConsumerRegistry | null = null;
  return {
    set: (next) => {
      current = next;
    },
    get: () => current,
  };
}

const activeRegistry = createActiveRegistry();
const topicMaps = new WeakMap<OutboxConsumerRegistry, TopicMap>();
const checkpointSources = new WeakMap<OutboxConsumerRegistry, () => string>();

function createOutboxDrainPreparation(): {
  readonly set: (prepare: () => Promise<void>) => void;
  readonly run: () => Promise<void>;
} {
  let prepare: (() => Promise<void>) | null = null;
  return {
    set: (next) => {
      prepare = next;
    },
    run: () => prepare?.() ?? Promise.resolve(),
  };
}

const outboxDrainPreparation = createOutboxDrainPreparation();

export function setOutboxDrainPreparation(prepare: () => Promise<void>): void {
  outboxDrainPreparation.set(prepare);
}

export async function prepareOutboxConsumers(): Promise<void> {
  await outboxDrainPreparation.run();
}

export function topicMapForRegistry(
  registry: OutboxConsumerRegistry
): TopicMap | undefined {
  return topicMaps.get(registry);
}

export function requestOutboxRegistry(
  all: OutboxConsumerRegistry
): OutboxConsumerRegistry {
  const requests = new OutboxConsumerRegistry();
  requests.registerAll(
    all
      .all()
      .filter(
        (consumer) =>
          consumer.delivery !== 'background' &&
          !consumer.id.startsWith('telemetry:')
      )
  );
  const topicMap = topicMaps.get(all);
  if (topicMap !== undefined) topicMaps.set(requests, topicMap);
  const nextCheckpoint = checkpointSources.get(all);
  if (nextCheckpoint !== undefined)
    checkpointSources.set(requests, nextCheckpoint);
  return requests;
}

export function setOutboxConsumerRegistry(
  next: OutboxConsumerRegistry,
  topicMap: TopicMap,
  nextCheckpoint?: () => string
): void {
  activeRegistry.set(next);
  topicMaps.set(next, topicMap);
  if (nextCheckpoint !== undefined) checkpointSources.set(next, nextCheckpoint);
}

export function nextComposedCheckpoint(now: () => number): string {
  const registry = activeRegistry.get();
  const next = registry === null ? undefined : checkpointSources.get(registry);
  return next !== undefined ? next() : createMonotonicCheckpoint(now).next();
}

export function getOutboxConsumerRegistry(): OutboxConsumerRegistry {
  const registry = activeRegistry.get();
  assert.defined(
    registry,
    'outbox registry: not composed — createServer sets it from the sub fold'
  );
  return registry;
}
