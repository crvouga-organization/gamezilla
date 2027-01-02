import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  compareCheckpoint,
  isContiguousRange,
} from '@platform/sync-engine-shared/push-applied';
import type { TopicNumbers } from './list-positions-types';

export type Numbers = Map<Topic, string>;

const NOTHING_SAID = '0';

export function numberIn(numbers: TopicNumbers | null, topic: Topic): string {
  return numbers?.get(topic) ?? NOTHING_SAID;
}

export function later(a: string, b: string): string {
  return compareCheckpoint(a, b) < 0 ? b : a;
}

export function raise(numbers: Numbers, topic: Topic, number: string): boolean {
  if (compareCheckpoint(number, numberIn(numbers, topic)) <= 0) return false;
  numbers.set(topic, number);
  return true;
}

export function step(
  numbers: Numbers | null | undefined,
  topic: Topic,
  number: string,
  coversFrom?: string
): boolean {
  if (
    numbers == null ||
    !isContiguousRange(numberIn(numbers, topic), number, coversFrom)
  )
    return false;
  numbers.set(topic, number);
  return true;
}

export function rowKey(table: string, id: unknown): string {
  return `${table}#${String(id)}`;
}

export type Books = {
  readonly open: number;
  readonly heard: TopicNumbers;
  readonly spoken: TopicNumbers;
};

export function assertBalanced({ open, heard, spoken }: Books): void {
  assert.nonNegativeInteger(open, 'a save ends once');
  for (const [topic, number] of spoken)
    assert.ok(
      compareCheckpoint(number, numberIn(heard, topic)) <= 0,
      'whatever was spoken was heard'
    );
}
