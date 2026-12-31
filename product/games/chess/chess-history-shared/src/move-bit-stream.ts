import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';

export type PrefixBucket = {
  readonly prefixBits: number;
  readonly prefixLength: number;
  readonly payloadBits: number;
  readonly base: number;
};

export type VarintRead = {
  readonly value: number;
  readonly next: number;
};

const MAX_BITS_PER_CALL = 24;
const MAX_VARINT_BYTES = 4;
const CRC8_POLY = 0x07;

export type BitWriter = {
  writeBits(value: number, bitCount: number): void;
  alignZero(): void;
  writeBytes(data: Uint8Array): void;
  byteLength(): number;
  toBytes(): Uint8Array;
};

export type BitReader = {
  readBit(): 0 | 1 | null;
  readBits(bitCount: number): number | null;
  consumeZeroPadding(): boolean;
  bytePosition(): number;
};

export function createBitWriter(): BitWriter {
  const bytes: number[] = [];
  let current = 0;
  let usedBits = 0;

  function alignZero(): void {
    assert.inRange(usedBits, 0, 7, 'usedBits must stay within 0..7');
    if (usedBits === 0) return;
    bytes.push(current << (8 - usedBits));
    current = 0;
    usedBits = 0;
  }

  return {
    writeBits(value, bitCount) {
      assert.inRange(
        bitCount,
        0,
        MAX_BITS_PER_CALL,
        'bitCount must be within 0..24'
      );
      assert.integer(value, 'bit value must be a safe integer');
      if (bitCount === 0) return;
      assert.inRange(
        value,
        0,
        2 ** bitCount - 1,
        'bit value must fit in bitCount'
      );
      for (let shift = bitCount - 1; shift >= 0; shift--) {
        current = (current << 1) | ((value >>> shift) & 1);
        usedBits += 1;
        if (usedBits === 8) {
          bytes.push(current);
          current = 0;
          usedBits = 0;
        }
      }
    },
    alignZero,
    writeBytes(data) {
      assert.equals(usedBits, 0, 'byte writes require byte alignment');
      for (const byte of data) bytes.push(byte);
    },
    byteLength() {
      return bytes.length + (usedBits === 0 ? 0 : 1);
    },
    toBytes() {
      alignZero();
      return Uint8Array.from(bytes);
    },
  };
}

function readBitsFrom(
  readBit: () => 0 | 1 | null,
  bitCount: number
): number | null {
  assert.inRange(bitCount, 0, MAX_BITS_PER_CALL, 'bitCount must be 0..24');
  let value = 0;
  for (let step = 0; step < bitCount; step++) {
    const bit = readBit();
    if (bit === null) return null;
    value = (value << 1) | bit;
  }
  return value;
}

export function createBitReader(
  data: Uint8Array,
  startOffset: number,
  limitOffset: number
): BitReader {
  assert.nonNegativeInteger(startOffset, 'startOffset must be non-negative');
  assert.inRange(
    limitOffset,
    startOffset,
    data.length,
    'limitOffset must stay within buffer bounds'
  );
  let index = startOffset;
  let bitOffset = 0;

  function readBit(): 0 | 1 | null {
    assert.inRange(bitOffset, 0, 7, 'bitOffset must stay within 0..7');
    if (index >= limitOffset) return null;
    const byte = present(data[index], 'bit reader byte');
    const bit = (byte >>> (7 - bitOffset)) & 1;
    bitOffset += 1;
    if (bitOffset === 8) {
      bitOffset = 0;
      index += 1;
    }
    return bit === 0 ? 0 : 1;
  }

  return {
    readBit,
    readBits: (bitCount) => readBitsFrom(readBit, bitCount),
    consumeZeroPadding() {
      assert.inRange(bitOffset, 0, 7, 'bitOffset must stay within 0..7');
      if (bitOffset === 0) return true;
      const byte = present(data[index], 'bit reader padding byte');
      const mask = (1 << (8 - bitOffset)) - 1;
      if ((byte & mask) !== 0) return false;
      bitOffset = 0;
      index += 1;
      return true;
    },
    bytePosition() {
      assert.equals(bitOffset, 0, 'bytePosition requires byte alignment');
      return index;
    },
  };
}

export function writeVarint(target: number[], value: number): void {
  assert.nonNegativeInteger(value, 'varint value must be non-negative');
  let remaining = value;
  for (let count = 0; count < MAX_VARINT_BYTES; count++) {
    const low = remaining & 0x7f;
    remaining = Math.floor(remaining / 128);
    if (remaining === 0) {
      target.push(low);
      return;
    }
    target.push(low | 0x80);
  }
  assert.fail('varint value exceeds 4-byte limit', { value });
}

export function readVarint(
  data: Uint8Array,
  start: number,
  limit: number
): VarintRead | null {
  let value = 0;
  let factor = 1;
  const bound = Math.min(limit, data.length);
  for (let count = 0; count < MAX_VARINT_BYTES; count++) {
    const offset = start + count;
    if (offset >= bound) return null;
    const byte = present(data[offset], 'varint byte');
    const low = byte & 0x7f;
    const continues = (byte & 0x80) !== 0;
    if (!continues && count > 0 && low === 0) return null;
    value += low * factor;
    if (!continues) return { value, next: offset + 1 };
    factor *= 128;
  }
  return null;
}

export function crc8(data: Uint8Array, length: number): number {
  assert.inRange(length, 0, data.length, 'crc8 length must be within buffer');
  let crc = 0;
  for (let index = 0; index < length; index++) {
    crc ^= data[index] ?? 0;
    for (let bit = 0; bit < 8; bit++) {
      crc =
        (crc & 0x80) !== 0
          ? ((crc << 1) ^ CRC8_POLY) & 0xff
          : (crc << 1) & 0xff;
    }
  }
  return crc;
}

export function encodePrefixIndex(
  writer: BitWriter,
  index: number,
  buckets: readonly PrefixBucket[]
): void {
  assert.nonNegativeInteger(index, 'prefix index must be non-negative');
  for (const bucket of buckets) {
    const span = 1 << bucket.payloadBits;
    if (index < bucket.base + span) {
      writer.writeBits(bucket.prefixBits, bucket.prefixLength);
      writer.writeBits(index - bucket.base, bucket.payloadBits);
      return;
    }
  }
  assert.fail('prefix index exceeds table capacity', { index });
}

function matchingBucket(
  prefix: number,
  prefixLength: number,
  buckets: readonly PrefixBucket[]
): PrefixBucket | undefined {
  return buckets.find(
    (bucket) =>
      bucket.prefixLength === prefixLength && bucket.prefixBits === prefix
  );
}

export function decodePrefixIndex(
  reader: BitReader,
  buckets: readonly PrefixBucket[]
): number | null {
  const maxPrefix = buckets.reduce(
    (best, bucket) => Math.max(best, bucket.prefixLength),
    0
  );
  let prefix = 0;
  for (let length = 1; length <= maxPrefix; length++) {
    const bit = reader.readBit();
    if (bit === null) return null;
    prefix = (prefix << 1) | bit;
    const bucket = matchingBucket(prefix, length, buckets);
    if (bucket === undefined) continue;
    const payload = reader.readBits(bucket.payloadBits);
    return payload === null ? null : bucket.base + payload;
  }
  return null;
}
