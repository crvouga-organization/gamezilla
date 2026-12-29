import { type ActorDefinition, actorEntry } from '@platform/actor-shared/actor';
import { type HubFrame, isPositionsByTopic, parseHubFrame } from './wire';

export type DecodedHubFrame =
  | Exclude<HubFrame, { op: 'msg' }>
  | { op: 'msg'; topic: string; data: unknown }
  | null;

export function decodeHub(raw: string): DecodedHubFrame {
  const frame = parseHubFrame(raw);
  if (frame?.op !== 'msg') return frame;
  try {
    return {
      op: 'msg',
      topic: frame.topic,
      data: JSON.parse(frame.data) as unknown,
    };
  } catch {
    return { op: 'msg', topic: frame.topic, data: undefined };
  }
}

function validGrants(frame: object): boolean {
  if (!('topics' in frame)) return false;
  const value = frame.topics;
  return (
    value === null ||
    (Array.isArray(value) && value.every((topic) => typeof topic === 'string'))
  );
}

function namesTopic(frame: object): boolean {
  return 'topic' in frame && typeof frame.topic === 'string';
}

const IS_VALID: Readonly<Record<string, (frame: object) => boolean>> = {
  grants: validGrants,
  seen: (frame) => 'positions' in frame && isPositionsByTopic(frame.positions),
  suback: namesTopic,
  refused: namesTopic,
  msg: (frame) => namesTopic(frame) && 'data' in frame,
};

export const hubDecode: ActorDefinition<string, DecodedHubFrame> = {
  name: 'hub-decode',
  input: (value): value is string => typeof value === 'string',
  output: (value): value is DecodedHubFrame => {
    if (value === null) return true;
    if (typeof value !== 'object' || !('op' in value)) return false;
    const op = String(value.op);
    return Object.hasOwn(IS_VALID, op) && IS_VALID[op]?.(value) === true;
  },
  create: () => decodeHub,
};
export default actorEntry(hubDecode);
