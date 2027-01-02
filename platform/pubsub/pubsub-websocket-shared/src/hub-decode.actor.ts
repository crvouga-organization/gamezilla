import { type ActorDefinition, actorEntry } from '@platform/actor-shared/actor';
import {
  type HubFrame,
  isPositionsByTopic,
  isRequestNameList,
  MUX_PROTOCOL_VERSION,
  parseHubFrame,
} from './wire';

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

function validTopicsField(frame: object): boolean {
  if (!('topics' in frame)) return false;
  const value = frame.topics;
  return (
    value === null ||
    (Array.isArray(value) && value.every((topic) => typeof topic === 'string'))
  );
}

function validGrants(frame: object): boolean {
  if (!validTopicsField(frame)) return false;
  if (
    'requestNames' in frame &&
    (!('mux' in frame) ||
      frame.mux !== MUX_PROTOCOL_VERSION ||
      !isRequestNameList(frame.requestNames))
  )
    return false;
  if (
    'grantsRefresh' in frame &&
    (!('mux' in frame) ||
      frame.mux !== MUX_PROTOCOL_VERSION ||
      frame.grantsRefresh !== true)
  )
    return false;
  return true;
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
  'sync.qr': (frame) =>
    'id' in frame &&
    typeof frame.id === 'string' &&
    'status' in frame &&
    typeof frame.status === 'number' &&
    'results' in frame,
  'sync.mr': (frame) =>
    'id' in frame &&
    typeof frame.id === 'string' &&
    'status' in frame &&
    typeof frame.status === 'number' &&
    'results' in frame,
  'sync.http': (frame) =>
    'id' in frame &&
    typeof frame.id === 'string' &&
    'reason' in frame &&
    (frame.reason === 'busy' || frame.reason === 'too_large'),
  'auth.revoked': (frame) =>
    'reason' in frame &&
    typeof frame.reason === 'string' &&
    'epoch' in frame &&
    typeof frame.epoch === 'number',
  'obs.full': () => true,
  'grants.updated': validTopicsField,
  'grants.retry': (frame) => !('rebind' in frame) || frame.rebind === true,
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
