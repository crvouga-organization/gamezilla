export type Topic = string;

const TOPIC_PATTERN = /^[a-z0-9_-]+(:[A-Za-z0-9_-]+)*$/;
const TOPIC_MAX_LENGTH = 128;

const EVERYBODYS_PREFIX = 'system:';

export function isEverybodysTopic(topic: Topic): boolean {
  return topic.startsWith(EVERYBODYS_PREFIX);
}

function problemOf(t: string): string | null {
  if (t.length === 0 || t.length > TOPIC_MAX_LENGTH)
    return `length must be 1–${String(TOPIC_MAX_LENGTH)} (got ${String(t.length)})`;
  if (t.includes('/') || t.includes('+') || t.includes('#'))
    return `'/', '+', and '#' are not allowed (got ${JSON.stringify(t)})`;
  if (!TOPIC_PATTERN.test(t))
    return `must match ${TOPIC_PATTERN.source} (got ${JSON.stringify(t)})`;
  return null;
}

export function isValidTopic(t: string): boolean {
  return problemOf(t) === null;
}

export function assertValidTopic(t: string): asserts t is Topic {
  const problem = problemOf(t);
  if (problem !== null) throw new Error(`Invalid topic: ${problem}`);
}
