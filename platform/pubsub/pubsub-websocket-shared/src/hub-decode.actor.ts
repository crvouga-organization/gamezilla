import { type ActorDefinition, actorEntry } from '@platform/async-shared/actor';
import { type HubFrame, parseHubFrame } from './wire';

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

export const hubDecode: ActorDefinition<string, DecodedHubFrame> = {
  name: 'hub-decode',
  input: (value): value is string => typeof value === 'string',
  output: (value): value is DecodedHubFrame => {
    if (value === null) return true;
    if (typeof value !== 'object' || !('op' in value)) return false;
    if (value.op === 'grants') return validGrants(value);
    return (
      'topic' in value &&
      typeof value.topic === 'string' &&
      (value.op === 'suback' ||
        value.op === 'refused' ||
        (value.op === 'msg' && 'data' in value))
    );
  },
  create: () => decodeHub,
};
export default actorEntry(hubDecode);
