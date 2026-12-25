import { expect, test } from 'bun:test';
import {
  encodeEmulatesPostgresSnapshotEnvelope,
  parseEmulatesPostgresSnapshotEnvelope,
} from '@platform/sql-client-postgres-shared/emulates-postgres-snapshot';
import { repairEmulatesPostgresPgmmBigintSlots } from '@platform/sql-client-postgres-shared/repair-pgmm-bigint-slots';

const encoder = new TextEncoder();
test('snapshot envelope preserves binary bytes, not UTF-8 substitutes', () => {
  const data = new Uint8Array([
    80,
    71,
    77,
    77,
    ...Array.from({ length: 256 }, (_, i) => i),
  ]);
  const encoded = encodeEmulatesPostgresSnapshotEnvelope(data);
  const decoded = parseEmulatesPostgresSnapshotEnvelope(encoded);
  expect(decoded).toEqual(data);
  decoded.fill(0);
  expect(parseEmulatesPostgresSnapshotEnvelope(encoded)).toEqual(data);
});
test('reject incomplete and foreign snapshot payloads before storage replacement', () => {
  const envelope = { v: 1, kind: 'emulates-postgres', pgmmB64: btoa('PGMM') };
  const parse = (value: unknown) =>
    parseEmulatesPostgresSnapshotEnvelope(
      encoder.encode(JSON.stringify(value))
    );
  for (const invalid of [
    null,
    0,
    {},
    { ...envelope, v: 2 },
    { ...envelope, kind: 'emulates-sqlite' },
    { ...envelope, pgmmB64: 42 },
  ]) {
    expect(() => parse(invalid)).toThrow('unsupported snapshot format');
  }
  expect(() =>
    parseEmulatesPostgresSnapshotEnvelope(encoder.encode('{'))
  ).toThrow('expected JSON');
  expect(() => parse({ ...envelope, pgmmB64: btoa('PGM') })).toThrow(
    'missing PGMM magic'
  );
  expect(() => parse({ ...envelope, pgmmB64: btoa('SQLM') })).toThrow(
    'missing PGMM magic'
  );
  expect(() => parse({ ...envelope, pgmmB64: '%%' })).toThrow();
});

test('restore materializes timestamp, interval and integer fields without normalizing textual identifiers', () => {
  const seq: Record<string, unknown> = {
    increment: '2',
    minValue: 1,
    maxValue: '9223372036854775807',
    startValue: 1,
    cache: 16n,
    lastValue: '9007199254740993',
  };
  const schema = {
    sequences: new Map([['transfer', seq]]),
    tables: new Map([['events', eventTable()]]),
  };
  const state = {
    schemas: new Map([['billing', schema]]),
    sequenceCurrval: new Map([['transfer', seq['lastValue']]]),
  };
  repairEmulatesPostgresPgmmBigintSlots({ state });
  expect(schema.tables.get('events')?.mutableRows()).toEqual([
    [
      9007199254740993n,
      -12n,
      11n,
      42n,
      1250n,
      { micros: 12000n, offset: 2 },
      { days: 3, micros: -23n },
      '00045',
      false,
    ],
    [null, null, null, null, null, null, null, '0', null],
  ]);
  expect(seq).toEqual({
    increment: 2n,
    minValue: 1n,
    maxValue: 9223372036854775807n,
    startValue: 1n,
    cache: 16n,
    lastValue: 9007199254740993n,
  });
  expect(state.sequenceCurrval.get('transfer')).toBe(9007199254740993n);
  repairEmulatesPostgresPgmmBigintSlots({ state });
  expect(seq['lastValue']).toBe(9007199254740993n);
});

function eventTable() {
  let materialized = false;
  const rows: unknown[][] = [
    [
      '9007199254740993',
      -12,
      11,
      '42',
      1250,
      { micros: 12000, offset: 2 },
      { days: 3, micros: '-23' },
      '00045',
      false,
    ],
    [null, null, null, null, null, null, null, '0', null],
  ];
  return {
    columns: [
      'int8',
      { id: 'timestamp' },
      'timestamptz',
      'time',
      'money',
      'timetz',
      'interval',
      'text',
      {},
    ].map((type) => ({ type })),
    materializeSlab() {
      materialized = true;
    },
    mutableRows() {
      if (!materialized) throw new Error('not materialized');
      return rows;
    },
  };
}
