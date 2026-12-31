import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';

export const DOORBELL_PATH = '/api/pubsub/doorbell';

export type Doorbells = {
  readonly listen: (door: string, onRing: () => void) => () => void;
  readonly ring: (door: string) => Promise<void>;
};

const DOOR = /^[a-z]{1,32}:[A-Za-z0-9_-]{1,64}$/u;
const TOPIC_PREFIX = 'doorbell:';

export function isDoor(value: string | null): value is string {
  return value !== null && DOOR.test(value);
}

export function doorbellTopic(door: string): Topic {
  assert.ok(isDoor(door), 'a doorbell needs a named door');
  return `${TOPIC_PREFIX}${door}`;
}

export function isDoorbellTopic(topic: Topic): boolean {
  return topic.startsWith(TOPIC_PREFIX);
}

export function doorbellUrl(door: string): string {
  assert.ok(isDoor(door), 'a doorbell needs a named door');
  return `${DOORBELL_PATH}?door=${encodeURIComponent(door)}`;
}

export function askedDoor(url: string): string | null {
  const door = new URL(url).searchParams.get('door');
  return isDoor(door) ? door : null;
}
