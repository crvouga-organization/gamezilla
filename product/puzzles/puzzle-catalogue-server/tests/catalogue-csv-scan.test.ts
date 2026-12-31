import { expect, test } from 'bun:test';
import {
  CatalogueSourceError,
  createCsvHeaderReader,
  MAX_RECORD_BYTES,
  scanCsvRecords,
} from '@product/puzzle-import-shared/catalogue-csv-scan';

const bytes = (text: string) => new TextEncoder().encode(text);

test('a scan stops at the first record boundary at or after the limit', () => {
  const scan = scanCsvRecords(bytes('aaaa\nbbbb\ncccc\n'), {
    limit: 6,
    final: false,
  });
  expect(scan).toEqual({ records: ['aaaa', 'bbbb'], end: 10 });
});

test('a boundary inside a quoted field is not a boundary', () => {
  const scan = scanCsvRecords(bytes('a,"x\ny\nz",b\nnext\n'), {
    limit: 1,
    final: false,
  });
  expect(scan).toEqual({ records: ['a,"x\ny\nz",b'], end: 12 });
});

test('escaped quotes keep the field quoted state balanced', () => {
  const scan = scanCsvRecords(bytes('a,"he said ""hi""\nthere",b\nrest\n'), {
    limit: 1,
    final: false,
  });
  expect(scan.records).toEqual(['a,"he said ""hi""\nthere",b']);
});

test('carriage returns, blank lines and a missing final newline are handled', () => {
  const scan = scanCsvRecords(bytes('a\r\n\r\nb\r\nlast'), {
    limit: Number.POSITIVE_INFINITY,
    final: true,
  });
  expect(scan).toEqual({ records: ['a', 'b', 'last'], end: 12 });
});

test('multi-byte text is decoded per record and invalid UTF-8 is refused', () => {
  expect(
    scanCsvRecords(bytes('é,日本\nñ\n'), {
      limit: Number.POSITIVE_INFINITY,
      final: true,
    }).records
  ).toEqual(['é,日本', 'ñ']);
  expect(() =>
    scanCsvRecords(new Uint8Array([0x61, 0xff, 0x0a]), {
      limit: 1,
      final: true,
    })
  ).toThrow('The file is not valid UTF-8 text.');
});

test('an unterminated quote at the end of the file and an oversized record are refused', () => {
  expect(() =>
    scanCsvRecords(bytes('a,"open\nstill'), { limit: 1, final: true })
  ).toThrow('The CSV ends inside a quoted field.');
  expect(() =>
    scanCsvRecords(bytes(`${'x'.repeat(MAX_RECORD_BYTES + 1)}\n`), {
      limit: 1,
      final: true,
    })
  ).toThrow(CatalogueSourceError);
  expect(() =>
    scanCsvRecords(bytes('no newline in a partial range'), {
      limit: 1,
      final: false,
    })
  ).toThrow('oversized record');
});

test('a header without a line break is complete only at end of input', () => {
  const read = createCsvHeaderReader();
  expect(read(bytes('Id,Position'))).toBeUndefined();
  expect(read(undefined)).toEqual({
    record: 'Id,Position',
    bytes: bytes('Id,Position'),
  });
  expect(createCsvHeaderReader()(bytes('\n'))?.record).toBeUndefined();
});

test('a fragmented header preserves split UTF-8, CRLF and the first data row', () => {
  const input = bytes('Id,Posición\r\n1,open\n');
  const newline = input.indexOf(10);
  const read = createCsvHeaderReader();
  for (let i = 0; i < newline; i += 1) {
    expect(read(input.subarray(i, i + 1))).toBeUndefined();
  }
  expect(read(input.subarray(newline))).toEqual({
    record: 'Id,Posición',
    bytes: input,
  });
});

test('the byte limit includes only the header, including across chunks', () => {
  const full = bytes('x'.repeat(MAX_RECORD_BYTES));
  const read = createCsvHeaderReader();
  expect(read(full)).toBeUndefined();
  expect(read(bytes('\nrow'))?.record?.length).toBe(MAX_RECORD_BYTES);
  const oversized = createCsvHeaderReader();
  expect(oversized(full)).toBeUndefined();
  expect(() => oversized(bytes('x\n'))).toThrow('oversized record');
  expect(() =>
    createCsvHeaderReader()(bytes('x'.repeat(MAX_RECORD_BYTES + 1)))
  ).toThrow('oversized record');
});
