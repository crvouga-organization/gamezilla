import { describe, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  MAX_UNSAVED_ENTRIES,
  MAX_UNSAVED_READ_ENTRIES,
  returnedEntries,
} from '@platform/room-shared/unsaved';
import {
  parseClientToServerWire,
  parseServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';

const entry = (seq: number) => ({
  seq,
  event: {
    type: asKeyword('chess/moved'),
    payload: { move: `m${String(seq)}` },
  },
  actor: { id: 'alice', clientId: 'phone' },
  ts: seq * 1_000,
});
const entries = (from: number, count: number) =>
  Array.from({ length: count }, (_, at) => entry(from + at));
const ids = (count: number) =>
  Array.from({ length: count }, (_, at) => `c${String(at)}`);
const unsaved = { after: 4, ids: ['a', 'b'], seal: 'sealed' };

const nonsense: readonly (readonly [string, unknown])[] = [
  ['nothing', undefined],
  ['a text', 'sealed'],
  ['no entries', { ...unsaved, ids: [] }],
  ['no list of entries', { ...unsaved, ids: 'ab' }],
  ['an entry without a name', { ...unsaved, ids: ['a', 7] }],
  ['no seal', { ...unsaved, seal: '' }],
  ['a seal that is no text', { ...unsaved, seal: 7 }],
  ['a place before the start', { ...unsaved, after: -1 }],
  ['half a place', { ...unsaved, after: 4.5 }],
  ['no place', { ...unsaved, after: '4' }],
  ['too many entries', { ...unsaved, ids: ids(MAX_UNSAVED_READ_ENTRIES + 1) }],
];

describe('a room says which entries it has not saved yet', () => {
  const welcome = {
    v: WIRE_VERSION,
    kind: 'welcome',
    fromSeq: 0,
    lastSeq: 6,
    entries: entries(1, 6),
  };
  const told = {
    v: WIRE_VERSION,
    kind: 'committed',
    commandId: 'b',
    entries: [entry(6)],
  };
  const { commandId: _one, ...plain } = told;
  const several = { ...plain, commands: [{ id: 'b', events: 1 }] };

  test.each([
    ['welcome', welcome],
    ['answer', told],
    ['answer to several commands', several],
    ['report', plain],
  ])('in a %s', (_what, frame) => {
    expect<unknown>(parseServerToClientWire({ ...frame, unsaved })).toEqual({
      ...frame,
      unsaved,
    });
    for (const [, wrong] of nonsense)
      expect<unknown>(
        parseServerToClientWire({ ...frame, unsaved: wrong })
      ).toEqual(frame);
  });

  test('readers accept up to 120 while writers remain at 80', () => {
    expect(MAX_UNSAVED_ENTRIES).toBe(80);
    expect(MAX_UNSAVED_READ_ENTRIES).toBe(120);
    const most = { ...unsaved, ids: ids(MAX_UNSAVED_READ_ENTRIES) };
    expect<unknown>(
      parseServerToClientWire({ ...told, unsaved: most })
    ).toEqual({ ...told, unsaved: most });
    const tooMany = { ...unsaved, ids: ids(MAX_UNSAVED_READ_ENTRIES + 1) };
    expect<unknown>(
      parseServerToClientWire({ ...told, unsaved: tooMany })
    ).toEqual(told);
  });
});

describe('a phone that asks what it missed', () => {
  const ask = { v: WIRE_VERSION, kind: 'sync', fromSeq: 6 };
  const returns = { ...unsaved, entries: entries(5, 2) };

  test('says that it keeps entries, or nothing about it', () => {
    expect<unknown>(
      parseClientToServerWire({ ...ask, keepsEntries: true })
    ).toEqual({ ...ask, keepsEntries: true });
    for (const keepsEntries of [false, 'true', 1, null])
      expect<unknown>(
        parseClientToServerWire({ ...ask, keepsEntries })
      ).toEqual(ask);
  });

  test('brings the entries back that it was asked to keep', () => {
    expect<unknown>(parseClientToServerWire({ ...ask, returns })).toEqual({
      ...ask,
      returns,
    });
  });

  test('accepts 120 returned entries and drops 121', () => {
    const full = {
      after: 4,
      ids: ids(MAX_UNSAVED_READ_ENTRIES),
      seal: 'sealed',
      entries: entries(5, MAX_UNSAVED_READ_ENTRIES),
    };
    expect<unknown>(parseClientToServerWire({ ...ask, returns: full })).toEqual(
      { ...ask, returns: full }
    );
    const tooMany = {
      after: 4,
      ids: ids(MAX_UNSAVED_READ_ENTRIES + 1),
      seal: 'sealed',
      entries: entries(5, MAX_UNSAVED_READ_ENTRIES + 1),
    };
    expect<unknown>(
      parseClientToServerWire({ ...ask, returns: tooMany })
    ).toEqual(ask);
  });

  test.each([
    ...nonsense.map(
      ([what, wrong]) =>
        [
          what,
          typeof wrong === 'object' ? { ...returns, ...wrong } : wrong,
        ] as const
    ),
    ['fewer entries than names', { ...returns, entries: entries(5, 1) }],
    ['entries from another place', { ...returns, entries: entries(6, 2) }],
    ['entries with a gap', { ...returns, entries: [entry(5), entry(7)] }],
    ['something that is no entry', { ...returns, entries: [entry(5), null] }],
    ['no entries at all', unsaved],
  ])('is still answered when it brings back %s', (_what, wrong) => {
    expect<unknown>(
      parseClientToServerWire({ ...ask, returns: wrong })
    ).toEqual(ask);
  });
});

describe('what a phone can bring back', () => {
  test('is the end of its own copy when that is what the room named', () => {
    expect(returnedEntries(unsaved, entries(1, 6))).toEqual({
      ...unsaved,
      entries: entries(5, 2),
    });
  });

  test('is nothing when the room named nothing or something else', () => {
    expect(returnedEntries(null, entries(1, 6))).toBeNull();
    expect(returnedEntries(unsaved, entries(1, 5))).toBeNull();
    expect(returnedEntries(unsaved, entries(1, 7))).toBeNull();
    expect(returnedEntries({ ...unsaved, after: 0 }, [entry(1)])).toBeNull();
    expect(returnedEntries(unsaved, [])).toBeNull();
  });
});

test('only an explicit supported limit from a keeper advertises longer recovery', () => {
  const ask = { v: WIRE_VERSION, kind: 'sync', fromSeq: 6 };
  const legacy = { ...ask, keepsEntries: true };
  const current = { ...legacy, entryLimit: 120 };
  expect<unknown>(parseClientToServerWire(current)).toEqual(current);
  expect<unknown>(parseClientToServerWire({ ...ask, entryLimit: 120 })).toEqual(
    ask
  );
  for (const entryLimit of [undefined, '120', -1, 80, 121, true])
    expect<unknown>(parseClientToServerWire({ ...legacy, entryLimit })).toEqual(
      legacy
    );
});
