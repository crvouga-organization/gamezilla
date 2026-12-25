import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { OutboxConsumerDef } from '@pkgs/outbox-shared-ts/types';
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

type OutboxDrainPreparation = (eventTypes?: readonly string[]) => Promise<void>;

function createOutboxDrainPreparation(): {
  readonly set: (prepare: OutboxDrainPreparation) => void;
  readonly run: (eventTypes?: readonly string[]) => Promise<void>;
} {
  let prepare: OutboxDrainPreparation | null = null;
  return {
    set: (next) => {
      prepare = next;
    },
    run: (eventTypes) => prepare?.(eventTypes) ?? Promise.resolve(),
  };
}

const outboxDrainPreparation = createOutboxDrainPreparation();

export function setOutboxDrainPreparation(
  prepare: OutboxDrainPreparation
): void {
  outboxDrainPreparation.set(prepare);
}

export async function prepareOutboxConsumers(
  eventTypes?: readonly string[]
): Promise<void> {
  await outboxDrainPreparation.run(eventTypes);
}

export function topicMapForRegistry(
  registry: OutboxConsumerRegistry
): TopicMap | undefined {
  return topicMaps.get(registry);
}

function isBackgroundConsumer(consumer: OutboxConsumerDef): boolean {
  return (
    consumer.delivery === 'background' || consumer.id.startsWith('telemetry:')
  );
}

function filterOutboxRegistry(
  all: OutboxConsumerRegistry,
  keep: (consumer: OutboxConsumerDef) => boolean
): OutboxConsumerRegistry {
  const filtered = new OutboxConsumerRegistry();
  filtered.registerAll(all.all().filter(keep));
  const topicMap = topicMaps.get(all);
  if (topicMap !== undefined) topicMaps.set(filtered, topicMap);
  const nextCheckpoint = checkpointSources.get(all);
  if (nextCheckpoint !== undefined)
    checkpointSources.set(filtered, nextCheckpoint);
  return filtered;
}

export function requestOutboxRegistry(
  all: OutboxConsumerRegistry
): OutboxConsumerRegistry {
  return filterOutboxRegistry(
    all,
    (consumer) => !isBackgroundConsumer(consumer)
  );
}

export function backgroundOutboxRegistry(
  all: OutboxConsumerRegistry
): OutboxConsumerRegistry {
  return filterOutboxRegistry(all, isBackgroundConsumer);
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
