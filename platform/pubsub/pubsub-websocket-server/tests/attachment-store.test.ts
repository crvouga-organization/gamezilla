import { describe, expect, test } from 'bun:test';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import {
  grantsThatFit,
  noteSocket,
  readSocketNote,
} from '@platform/pubsub-websocket-server/attachment-store';

const NOTE_BYTES_AT_MOST = 2_048;
const room = (at: number) =>
  `room:00000000-0000-4000-8000-${String(at).padStart(12, '0')}`;
const grantsOf = (rooms: number) => [
  'user:00000000-0000-4000-8000-000000000000',
  'system:client_config',
  ...Array.from({ length: rooms }, (_, at) => room(at)),
];

const varint = (value: number) => (value < 128 ? 1 : value < 16_384 ? 2 : 3);

function partsOf(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) return value;
  return typeof value === 'object' && value !== null
    ? Object.entries(value).flat()
    : [];
}

function ownBytes(value: unknown): number {
  if (value === null) return 1;
  if (typeof value === 'number') return 1 + varint(value * 2);
  if (typeof value === 'string')
    return [...value].every((letter) => letter.charCodeAt(0) <= 0xff)
      ? 1 + varint(value.length) + value.length
      : 2 + varint(value.length * 2) + value.length * 2;
  return Array.isArray(value) ? 3 + 2 * varint(value.length) : 3;
}

function bytesInV8(note: unknown): number {
  let bytes = 0;
  const { complete } = boundedWalk(
    [note],
    partsOf,
    (value) => {
      bytes += ownBytes(value);
    },
    10_000
  );
  expect(complete).toBe(true);
  return bytes;
}

function socket() {
  let held: unknown = null;
  const ws: WebSocket = Object.assign(Object.create(null), {
    serializeAttachment: (value: unknown) => {
      held = structuredClone(value);
    },
    deserializeAttachment: () => held,
  });
  return { ws, bytes: () => 2 + bytesInV8(held) };
}

const connId = '00000000-0000-4000-8000-00000000c0de';

describe('what a sleeping hub remembers of a connection', () => {
  test('comes back as it was', () => {
    const { ws } = socket();
    const grants = grantsOf(3);
    const note = { connId, grants, topics: [grants[0] ?? '', grants[4] ?? ''] };
    noteSocket(ws, note);
    expect(readSocketNote(ws)).toEqual(note);
  });

  test('keeps topics of a connection that may follow everything', () => {
    const { ws } = socket();
    noteSocket(ws, { connId, grants: null, topics: ['a', 'b'] });
    expect(readSocketNote(ws)).toEqual({
      connId,
      grants: null,
      topics: ['a', 'b'],
    });
  });

  // regression: too-many-open-spaces-cost-live-updates
  test('fits however many spaces somebody has open', () => {
    for (const grants of [
      grantsOf(0),
      grantsOf(30),
      grantsOf(500),
      ['user:one', ...Array.from({ length: 90 }, (_, at) => `room:★${at}`)],
    ]) {
      const { bytes, ws } = socket();
      const kept = grantsThatFit(grants) ?? [];
      noteSocket(ws, { connId, grants: kept, topics: kept });
      expect(bytes()).toBeLessThanOrEqual(NOTE_BYTES_AT_MOST);
      expect(grants.slice(0, kept.length)).toEqual([...kept]);
    }
    expect(grantsThatFit(grantsOf(30))).toHaveLength(32);
    expect(grantsThatFit(null)).toBeNull();
  });
});
