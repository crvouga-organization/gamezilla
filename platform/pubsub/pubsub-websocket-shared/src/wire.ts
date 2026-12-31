import type { Topic } from '@platform/pubsub-shared/topic';

export type ClientFrame =
  | { readonly op: 'sub'; readonly topic: Topic }
  | { readonly op: 'unsub'; readonly topic: Topic }
  | { readonly op: 'pub'; readonly topic: Topic; readonly data: string }
  | { readonly op: 'look'; readonly patiently: boolean };

export type PositionsByTopic = Readonly<Record<Topic, string>>;

type Returning = { readonly returnWithinMs?: number };

type Admission = Returning & {
  readonly op: 'grants';
  readonly topics: readonly Topic[] | null;
  readonly answersLooks?: true;
};

type Sighting = Returning & {
  readonly op: 'seen';
  readonly positions: PositionsByTopic;
};

export type HubFrame =
  | Admission
  | { readonly op: 'suback'; readonly topic: Topic; readonly position?: string }
  | { readonly op: 'refused'; readonly topic: Topic }
  | { readonly op: 'msg'; readonly topic: Topic; readonly data: string }
  | Sighting;

export const KEEPALIVE_PING = 'ping';
export const KEEPALIVE_PONG = 'pong';

export function encodeFrame(frame: ClientFrame | HubFrame): string {
  return JSON.stringify(frame);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function isTopicList(value: unknown): value is readonly Topic[] {
  return (
    Array.isArray(value) && value.every((topic) => typeof topic === 'string')
  );
}

export function isPositionsByTopic(value: unknown): value is PositionsByTopic {
  return (
    isRecord(value) &&
    Object.values(value).every((position) => typeof position === 'string')
  );
}

function returning({ returnWithinMs }: Record<string, unknown>): Returning {
  return typeof returnWithinMs === 'number' && returnWithinMs >= 0
    ? { returnWithinMs }
    : {};
}

function parseAdmission(frame: Record<string, unknown>): Admission | null {
  const { topics, answersLooks } = frame;
  if (topics !== null && !isTopicList(topics)) return null;
  return {
    op: 'grants',
    topics,
    ...(answersLooks === true ? { answersLooks } : {}),
    ...returning(frame),
  };
}

function parseSighting(frame: Record<string, unknown>): Sighting | null {
  const { positions } = frame;
  return isPositionsByTopic(positions)
    ? { op: 'seen', positions, ...returning(frame) }
    : null;
}

export function parseClientFrame(raw: string): ClientFrame | null {
  const frame = record(raw);
  if (frame === null) return null;
  if (frame['op'] === 'look')
    return { op: 'look', patiently: frame['patiently'] === true };
  if (typeof frame['topic'] !== 'string') return null;
  const topic = frame['topic'];
  if (frame['op'] === 'sub' || frame['op'] === 'unsub') {
    return { op: frame['op'], topic };
  }
  if (frame['op'] === 'pub' && typeof frame['data'] === 'string') {
    return { op: 'pub', topic, data: frame['data'] };
  }
  return null;
}

export function parseHubFrame(raw: string): HubFrame | null {
  const frame = record(raw);
  if (frame === null) return null;
  if (frame['op'] === 'grants') return parseAdmission(frame);
  if (frame['op'] === 'seen') return parseSighting(frame);
  if (typeof frame['topic'] !== 'string') return null;
  const topic = frame['topic'];
  if (frame['op'] === 'suback') {
    const position = frame['position'];
    return typeof position === 'string'
      ? { op: 'suback', topic, position }
      : { op: 'suback', topic };
  }
  if (frame['op'] === 'refused') return { op: 'refused', topic };
  if (frame['op'] === 'msg' && typeof frame['data'] === 'string') {
    return { op: 'msg', topic, data: frame['data'] };
  }
  return null;
}
