import { expect, test } from 'bun:test';
import { serialize } from 'node:v8';
import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  isSealOf,
  sealOf,
} from '@platform/room-adapter-durable-object-shared/seal';
import {
  decodeHeldEntriesV2,
  encodeHeldEntriesV2,
  type HeldEntriesV2,
  isHeldEntriesV2,
  readRoomSocketAttachment,
  readRoomSocketHeader,
  writeRoomSocketAttachment,
} from '@platform/room-adapter-durable-object-shared/socket-attachment';
import {
  type HeldEntries,
  UnsavedTail,
} from '@platform/room-adapter-durable-object-shared/unsaved-tail';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import { assertRoomModuleName } from '@platform/room-shared/types';
import {
  MAX_UNSAVED_ENTRIES,
  unsavedText,
} from '@platform/room-shared/unsaved';
import { fakeHibernatableSocket } from './fake-socket';

const MAX_HELD_BYTES = 12_000;
const MAX_ATTACHMENT_BYTES = 16_384;
const START_MS = 1_800_000_000_000;
const UUID_WHITE = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';
const UUID_BLACK = '6ba7b811-9dad-41d1-80b4-00c04fd430c8';
const UUID_GAME = '550e8400-e29b-41d4-a716-446655440000';
const MOVE_TYPE = asKeyword('chess-match/mv');
const OTHER_TYPE = asKeyword('chess/moved');
const MODULE_NAME = assertRoomModuleName('chess-match');
const utf8Decoder = new TextDecoder();

function makeUuidV4(index: number): string {
  const tail = index.toString(16).padStart(12, '0');
  return `7c9e6679-7425-40de-944b-${tail}`;
}

function makeAttachment<T>(held: T) {
  return {
    connId: 'conn-alice',
    identityRaw: UUID_WHITE,
    clientId: 'client-alice',
    moduleName: MODULE_NAME,
    topic: `chess-match:${UUID_GAME}`,
    traceparent: null,
    grants: [],
    keepsEntries: true as const,
    held,
  };
}

function makeSocketWithRawHeld(held: unknown): WebSocket {
  return fakeHibernatableSocket(makeAttachment(held));
}

function makeCompactHeld(count: number): HeldEntries {
  return {
    after: 1,
    entries: Array.from({ length: count }, (_, idx) => ({
      seq: idx + 2,
      event: {
        type: MOVE_TYPE,
        payload: [
          2,
          idx % 2 === 0 ? 'e2e4' : 'e7e5',
          [300_000 - idx * 1_200, 300_000 - idx * 900, START_MS + idx * 1_500],
        ],
      },
      actor: {
        id: idx % 2 === 0 ? UUID_WHITE : UUID_BLACK,
        clientId: idx % 2 === 0 ? 'client-white' : 'client-black',
      },
      ts: START_MS + idx * 1_500,
      _cid: makeUuidV4(idx + 1),
    })),
  };
}

function makeEdgeHeld(): HeldEntries {
  const maxId = 'A'.repeat(128);
  const twentyTwo = 'V1StGXR8_Z5jdHi6B-myT1';
  const tilde22 = `~${twentyTwo}`;
  const cids: readonly (string | undefined)[] = [
    makeUuidV4(42),
    makeUuidV4(99).toUpperCase(),
    twentyTwo,
    maxId,
    '~leading',
    '~~double',
    tilde22,
    '',
    undefined,
  ];
  return {
    after: 4,
    entries: cids.map((cid, idx) => ({
      seq: 5 + idx,
      event: {
        type: idx % 2 === 0 ? MOVE_TYPE : OTHER_TYPE,
        payload: idx === 0 ? [2, 'e2e4'] : { note: `entry-${String(idx)}♟` },
      },
      ...(idx % 2 === 0
        ? {}
        : { actor: { id: idx === 1 ? 'a:b' : 'a', clientId: 'b:c' } }),
      ...(idx % 3 === 0 ? {} : { ts: idx === 1 ? 0 : START_MS + idx * 100 }),
      ...(cid === undefined ? {} : { _cid: cid }),
    })),
  };
}

test('round-trips UUIDv4, nanoid, max-length, tilde, empty, and missing fields', async () => {
  const held = makeEdgeHeld();
  const bytes = encodeHeldEntriesV2(held);
  const decoded = decodeHeldEntriesV2(bytes);
  expect(decoded).not.toBeNull();
  expect(plainDeepEqual(decoded, held)).toBe(true);

  const parsedText = utf8Decoder.decode(bytes);
  expect(parsedText).not.toContain(makeUuidV4(42));
  expect(parsedText).toContain('~V1StGXR8_Z5jdHi6B-myT1');

  const topic = `chess-match:${UUID_GAME}`;
  const key = 'room-secret';
  const toUnsaved = (value: HeldEntries) => ({
    after: value.after,
    ids: value.entries.map((entry) => entry._cid ?? ''),
    entries: value.entries.map(({ _cid: _drop, ...entry }) => entry),
  });
  const seal = await sealOf(unsavedText(topic, toUnsaved(held)), key);
  if (decoded !== null) {
    expect(
      await isSealOf(unsavedText(topic, toUnsaved(decoded)), seal, key)
    ).toBe(true);
  }
});

test('round-trips empty entry list and rejects malformed v2 payloads', () => {
  const empty: HeldEntries = { after: 12, entries: [] };
  expect(
    plainDeepEqual(decodeHeldEntriesV2(encodeHeldEntriesV2(empty)), empty)
  ).toBe(true);

  const badJson: readonly string[] = [
    'not-json',
    '[1,0,0,[],[],[]]',
    '[2,0,0,[],[]]',
    '[2,-1,0,[],[],[]]',
    '[2,0,"bad",[],[],[]]',
    '[2,0,0,["not-a-keyword"],[],[]]',
    '[2,0,0,["chess/moved"],[["only-one"]],[]]',
    '[2,0,0,["chess/moved"],[],[[0,"c1",-1,0]]]',
    '[2,0,0,["chess/moved"],[],[[0,"c1",0,0,{}]]]',
    '[2,0,0,["chess/moved"],[],[[0,"c1",-1,1,{}]]]',
    '[2,0,0,["chess/moved"],[],[[0,123,-1,0,{}]]]',
    '[2,0,0,["chess/moved"],[],[[0,"AAAAAAAAAAAAAAAAAAAAAA",-1,0,{}]]]',
    '[2,0,0,["chess/moved"],[],[[0,"AAAAAAAAAAAAAAAAAAAAAB",-1,0,{}]]]',
    '[2,0,0,["chess/moved"],[],[[true,"c1",-1,0,{}]]]',
  ];
  const encoder = new TextEncoder();
  for (const raw of badJson) {
    expect(decodeHeldEntriesV2(encoder.encode(raw))).toBeNull();
  }
  expect(decodeHeldEntriesV2(new Uint8Array([0xff, 0xfe]))).toBeNull();
});

test('readRoomSocketAttachment decodes legacy v1, v2, and drops malformed v2', () => {
  const v1 = makeCompactHeld(3);
  const stored: { value: unknown } = { value: null };
  const rawV1Socket = makeSocketWithRawHeld(v1);
  expect(plainDeepEqual(readRoomSocketAttachment(rawV1Socket)?.held, v1)).toBe(
    true
  );

  const writerSocket = {
    ...fakeHibernatableSocket(null),
    serializeAttachment: (value: unknown) => {
      stored.value = value;
    },
    deserializeAttachment: () => stored.value,
  };
  writeRoomSocketAttachment(writerSocket, makeAttachment(v1));
  expect(
    typeof stored.value === 'object' &&
      stored.value !== null &&
      'held' in stored.value &&
      isHeldEntriesV2(stored.value.held)
  ).toBe(true);
  expect(plainDeepEqual(readRoomSocketAttachment(writerSocket)?.held, v1)).toBe(
    true
  );

  const v2: HeldEntriesV2 = { v: 2, bytes: encodeHeldEntriesV2(v1) };
  expect(isHeldEntriesV2(v2)).toBe(true);
  const v2Socket = makeSocketWithRawHeld(v2);
  expect(plainDeepEqual(readRoomSocketAttachment(v2Socket)?.held, v1)).toBe(
    true
  );

  for (const bad of [
    { v: 1, bytes: v2.bytes },
    { v: 3, bytes: v2.bytes },
    { v: 2, bytes: 'nope' },
    { v: 2, bytes: new Uint8Array([0xff, 0xfe]) },
  ]) {
    expect(isHeldEntriesV2(bad)).toBe(
      bad.v === 2 && bad.bytes instanceof Uint8Array
    );
    const socket = makeSocketWithRawHeld(bad);
    expect(readRoomSocketAttachment(socket)?.held).toBeUndefined();
  }
});

test('UTF-8 Uint8Array avoids V8 UTF-16 string doubling for non-Latin-1 Unicode', () => {
  const held: HeldEntries = {
    after: 1,
    entries: [
      {
        seq: 2,
        ts: START_MS,
        _cid: makeUuidV4(1),
        actor: { id: UUID_WHITE, clientId: 'client-alice' },
        event: { type: OTHER_TYPE, payload: { note: '♟'.repeat(3_000) } },
      },
    ],
  };
  const v1Bytes = serialize(makeAttachment(held)).byteLength;
  const v2: HeldEntriesV2 = { v: 2, bytes: encodeHeldEntriesV2(held) };
  const v2Bytes = serialize(makeAttachment(v2)).byteLength;
  expect(v2.bytes.byteLength).toBeLessThan(MAX_HELD_BYTES);
  expect(v2Bytes).toBeLessThan(v1Bytes + 4_000);
  expect(v2Bytes).toBeLessThan(MAX_ATTACHMENT_BYTES);
  expect(v2Bytes - v2.bytes.byteLength).toBeLessThan(1_024);
});

test('70, 80, and 120 compact plies fit under 12k UTF-8 and 16k V8 caps', () => {
  for (const plies of [70, 80, 120]) {
    const held = makeCompactHeld(plies);
    const bytes = encodeHeldEntriesV2(held);
    const v2: HeldEntriesV2 = { v: 2, bytes };
    const v8Bytes = serialize(makeAttachment(v2)).byteLength;
    expect(bytes.byteLength).toBeLessThan(MAX_HELD_BYTES);
    expect(v8Bytes).toBeLessThan(MAX_ATTACHMENT_BYTES);
    expect(plainDeepEqual(decodeHeldEntriesV2(bytes), held)).toBe(true);
  }
});

test('UnsavedTail.keep flushes on entry 121', () => {
  const heldRef: { value: HeldEntries | null } = { value: null };
  const tail = new UnsavedTail({
    holders: {
      hold: (next) => {
        heldRef.value = next;
        return true;
      },
      release: () => {
        heldRef.value = null;
      },
      held: () => heldRef.value,
    },
    createKey: () => 'seal-key',
  });
  expect(tail.saved(1, 'seal-key')).toBe(true);
  for (let i = 0; i < MAX_UNSAVED_ENTRIES; i += 1) {
    const ok = tail.keep([
      {
        seq: i + 2,
        ts: START_MS + i * 1_000,
        _cid: makeUuidV4(i + 1),
        event: { type: MOVE_TYPE, payload: [2, 'e2e4'] },
      },
    ]);
    expect(ok).toBe(true);
  }
  expect(tail.entries).toHaveLength(120);
  const overflow = tail.keep([
    {
      seq: 122,
      ts: START_MS + 120_000,
      _cid: makeUuidV4(121),
      event: { type: MOVE_TYPE, payload: [2, 'e7e5'] },
    },
  ]);
  expect(overflow).toBe(false);
  expect(tail.entries).toHaveLength(120);
});

test('selecting holders reads socket metadata without decoding the old moves', () => {
  const socket = makeSocketWithRawHeld({
    v: 2,
    get bytes() {
      throw new Error('unexpected decode');
    },
  });
  const header = readRoomSocketHeader(socket);
  expect(header?.hasHeld).toBe(true);
  expect(header?.note).toMatchObject({
    identityRaw: UUID_WHITE,
    keepsEntries: true,
    connId: 'conn-alice',
  });
  expect(header?.note).not.toHaveProperty('held');
});

test('an empty holder has no history to release', () => {
  const socket = makeSocketWithRawHeld(undefined);
  expect(readRoomSocketHeader(socket)?.hasHeld).toBe(false);
});

const FRIEND_PROGRESSED_TYPE = asKeyword('chess-custom-evt/progressed');
const BASE_FRIEND_GAME = {
  id: UUID_GAME,
  creator: UUID_WHITE,
  mode: 'vs-human',
  status: 'active',
  white: { kind: 'person', person: UUID_WHITE },
  black: { kind: 'person', person: UUID_BLACK },
  red: { kind: 'closed', person: '' },
  blue: { kind: 'closed', person: '' },
  sides: ['white', 'black'],
  ready: ['white', 'black'],
  minutes: 10,
  increment: 2,
  difficulty: {
    white: 'medium',
    black: 'medium',
    red: 'medium',
    blue: 'medium',
  },
  revision: 2,
  startedAt: START_MS,
  endedAt: null,
  moves: [],
  outcome: '',
  outcomeReason: '',
  drawAcceptedBy: [],
  drawOfferedBy: '',
  declinedOffers: [],
  awaiting: [],
  committed: [],
  standIns: [],
  hadStandIn: false,
} as const;

function makeFriendProgressedEntry(idx: number) {
  const isWhite = idx % 2 === 0;
  const fen = `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP${String(1 + (idx % 4))}PPP/RNBQKBNR ${isWhite ? 'b' : 'w'} KQkq - ${String(idx % 20)} ${String(Math.floor(idx / 2) + 1)}`;
  return {
    seq: idx + 11,
    event: {
      type: FRIEND_PROGRESSED_TYPE,
      payload: {
        game: {
          ...BASE_FRIEND_GAME,
          turnStartedAt: START_MS + (idx + 1) * 1_500,
          remaining: {
            white: 600_000 - idx * 900,
            black: 600_000 - idx * 700,
            red: 0,
            blue: 0,
          },
          turn: isWhite ? 'black' : 'white',
          fen,
        },
        base: idx,
        moves: [
          { uci: isWhite ? 'g1f3' : 'g8f6', san: isWhite ? 'Nf3' : 'Nf6' },
        ],
        commandId: makeUuidV4(idx + 1),
        reason: '',
      },
    },
    actor: {
      id: isWhite ? UUID_WHITE : UUID_BLACK,
      clientId: isWhite ? 'client-white.c' : 'client-black.c',
    },
    ts: START_MS + (idx + 1) * 1_500,
    _cid: makeUuidV4(idx + 1),
  };
}

function makeFriendProgressedHeld(count: number): HeldEntries {
  return {
    after: 10,
    entries: Array.from({ length: count }, (_, idx) =>
      makeFriendProgressedEntry(idx)
    ),
  };
}

test('70 and 120 friend GameSessionProgressed plies compress under 12k UTF-8 and 16k V8 caps with lossless seal', async () => {
  const topic = `space:${UUID_GAME}`;
  const key = 'friend-seal-key';
  const toUnsaved = (value: HeldEntries) => ({
    after: value.after,
    ids: value.entries.map((entry) => entry._cid ?? ''),
    entries: value.entries.map(({ _cid: _drop, ...entry }) => entry),
  });
  for (const plies of [70, 120]) {
    const held = makeFriendProgressedHeld(plies);
    const bytes = encodeHeldEntriesV2(held);
    expect(bytes[0]).toBe(0x7a);
    expect(bytes.byteLength).toBeLessThan(MAX_HELD_BYTES);
    const v8Bytes = serialize(makeAttachment({ v: 2, bytes })).byteLength;
    expect(v8Bytes).toBeLessThan(MAX_ATTACHMENT_BYTES);
    const decoded = decodeHeldEntriesV2(bytes);
    expect(decoded).not.toBeNull();
    expect(plainDeepEqual(decoded, held)).toBe(true);
    const seal = await sealOf(unsavedText(topic, toUnsaved(held)), key);
    if (decoded !== null) {
      expect(
        await isSealOf(unsavedText(topic, toUnsaved(decoded)), seal, key)
      ).toBe(true);
    }
  }
});

test('decodeHeldEntriesV2 rejects malformed compressed payloads and leaves oversized single entries uncompressed', () => {
  for (const bad of [
    new Uint8Array([]),
    new Uint8Array([0x7a]),
    new Uint8Array([0x7a, 0xf0]),
    new Uint8Array([0x7a, 0x20, 0x41]),
    new Uint8Array([0x7a, 0x10, 0x41, 0x00]),
    new Uint8Array([0x7a, 0x10, 0x41, 0x00, 0x00]),
    new Uint8Array([0x7a, 0x10, 0x41, 0x05, 0x00]),
    new Uint8Array([0x7a, 0x1f, 0x41, 0x01, 0x00, 0xff]),
    new Uint8Array([0x7a, 0x10, 0x41]),
  ]) {
    expect(decodeHeldEntriesV2(bad)).toBeNull();
  }
  const oversized: HeldEntries = {
    after: 1,
    entries: [
      {
        seq: 2,
        ts: START_MS,
        _cid: makeUuidV4(1),
        event: { type: OTHER_TYPE, payload: { note: 'x'.repeat(13_000) } },
      },
      {
        seq: 3,
        ts: START_MS + 1_000,
        _cid: makeUuidV4(2),
        event: { type: OTHER_TYPE, payload: { note: 'x'.repeat(13_000) } },
      },
    ],
  };
  const encoded = encodeHeldEntriesV2(oversized);
  expect(encoded[0]).toBe(0x5b);
  expect(encoded.byteLength).toBeGreaterThan(MAX_HELD_BYTES);
});
