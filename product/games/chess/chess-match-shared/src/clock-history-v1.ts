import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { BitReader, BitWriter } from './move-bit-stream';

export const CLOCK_HISTORY_VERSION_V1 = 1;
export const CLOCK_RESOLUTION_POLICY = 'replay-only' as const;

export type ClockQuantBand = {
  readonly startMs: number;
  readonly endMs: number;
  readonly stepMs: number;
  readonly baseTick: number;
  readonly steps: number;
};

export const CLOCK_QUANT_BANDS_V1: readonly ClockQuantBand[] = [
  { startMs: 0, endMs: 30_000, stepMs: 100, baseTick: 0, steps: 300 },
  { startMs: 30_000, endMs: 120_000, stepMs: 500, baseTick: 300, steps: 180 },
  {
    startMs: 120_000,
    endMs: 600_000,
    stepMs: 2_000,
    baseTick: 480,
    steps: 240,
  },
  {
    startMs: 600_000,
    endMs: 3_600_000,
    stepMs: 10_000,
    baseTick: 720,
    steps: 300,
  },
  {
    startMs: 3_600_000,
    endMs: 86_400_000,
    stepMs: 60_000,
    baseTick: 1_020,
    steps: 1_380,
  },
  {
    startMs: 86_400_000,
    endMs: 2_592_000_000,
    stepMs: 600_000,
    baseTick: 2_400,
    steps: 4_176,
  },
] as const;

export const MAX_CLOCK_MS_V1 = 2_592_000_000;
export const MAX_CLOCK_TICK_V1 = 6_576;

const INITIAL_TICK_BITS = 13;
const ESCAPE_MAGNITUDE_BITS = 13;

export type ClockPresenceMode = 'dense' | 'sparse';

export type ClockDecodeFailureCode =
  | 'truncated-bitstream'
  | 'clock-out-of-range'
  | 'invalid-flags';

export type ClockDecodeResult =
  | { readonly ok: true; readonly clocksMs: readonly (number | null)[] }
  | {
      readonly ok: false;
      readonly code: ClockDecodeFailureCode;
      readonly message: string;
    };

export function quantizeClockMs(remainingMs: number): number {
  assert.nonNegative(remainingMs, 'clock remainingMs must be non-negative');
  const clamped = Math.min(remainingMs, MAX_CLOCK_MS_V1);
  if (clamped >= MAX_CLOCK_MS_V1) return MAX_CLOCK_TICK_V1;
  const band = present(
    CLOCK_QUANT_BANDS_V1.find((entry) => clamped < entry.endMs),
    'clock quantization band'
  );
  assert.positive(band.stepMs, 'clock band stepMs must be positive');
  return band.baseTick + Math.round((clamped - band.startMs) / band.stepMs);
}

export function dequantizeClockTick(tick: number): number {
  assert.inRange(
    tick,
    0,
    MAX_CLOCK_TICK_V1,
    'clock tick must be within v1 bounds'
  );
  if (tick === MAX_CLOCK_TICK_V1) return MAX_CLOCK_MS_V1;
  const band = present(
    CLOCK_QUANT_BANDS_V1.find((entry) => tick < entry.baseTick + entry.steps),
    'clock dequantization band'
  );
  return band.startMs + (tick - band.baseTick) * band.stepMs;
}

function writeClockDelta(writer: BitWriter, delta: number): void {
  if (delta === 0) return writer.writeBits(0b0, 1);
  if (delta === 1) return writer.writeBits(0b10, 2);
  if (delta === 2) return writer.writeBits(0b110, 3);
  if (delta === -1) return writer.writeBits(0b11100, 5);
  if (delta >= 3 && delta <= 6) {
    writer.writeBits(0b11101, 5);
    return writer.writeBits(delta - 3, 2);
  }
  if (delta >= 7 && delta <= 22) {
    writer.writeBits(0b11110, 5);
    return writer.writeBits(delta - 7, 4);
  }
  writer.writeBits(0b11111, 5);
  if (delta >= 23) {
    writer.writeBits(0, 1);
    return writer.writeBits(delta - 23, ESCAPE_MAGNITUDE_BITS);
  }
  writer.writeBits(1, 1);
  writer.writeBits(-delta - 2, ESCAPE_MAGNITUDE_BITS);
}

function readEscapeDelta(reader: BitReader): number | null {
  const sign = reader.readBit();
  const magnitude = reader.readBits(ESCAPE_MAGNITUDE_BITS);
  if (sign === null || magnitude === null) return null;
  return sign === 0 ? 23 + magnitude : -(magnitude + 2);
}

function readSmallDelta(reader: BitReader): number | null {
  const branch = reader.readBit();
  if (branch === null) return null;
  if (branch === 0) return -1;
  const offset = reader.readBits(2);
  return offset === null ? null : 3 + offset;
}

function readHighDelta(reader: BitReader): number | null {
  const fourth = reader.readBit();
  if (fourth === null) return null;
  if (fourth === 0) return readSmallDelta(reader);
  const fifth = reader.readBit();
  if (fifth === null) return null;
  if (fifth === 0) {
    const offset = reader.readBits(4);
    return offset === null ? null : 7 + offset;
  }
  return readEscapeDelta(reader);
}

function readClockDelta(reader: BitReader): number | null {
  const first = reader.readBit();
  if (first === null) return null;
  if (first === 0) return 0;
  const second = reader.readBit();
  if (second === null) return null;
  if (second === 0) return 1;
  const third = reader.readBit();
  if (third === null) return null;
  if (third === 0) return 2;
  return readHighDelta(reader);
}

export function writeQuantizedClocksV1(
  writer: BitWriter,
  clocksMs: readonly (number | null)[],
  presenceMode: ClockPresenceMode
): void {
  const previous: [number | null, number | null] = [null, null];
  for (let ply = 0; ply < clocksMs.length; ply++) {
    const value = clocksMs[ply] ?? null;
    if (presenceMode === 'sparse') writer.writeBits(value === null ? 0 : 1, 1);
    if (value === null) continue;
    const tick = quantizeClockMs(value);
    const side = ply & 1;
    const prior = previous[side] ?? null;
    if (prior === null) writer.writeBits(tick, INITIAL_TICK_BITS);
    else writeClockDelta(writer, prior - tick);
    previous[side] = tick;
  }
}

function readNextTick(reader: BitReader, prior: number | null): number | null {
  if (prior === null) return reader.readBits(INITIAL_TICK_BITS);
  const delta = readClockDelta(reader);
  return delta === null ? null : prior - delta;
}

type ClockPlyRead =
  | { readonly ok: true; readonly ms: number | null }
  | {
      readonly ok: false;
      readonly code: ClockDecodeFailureCode;
      readonly message: string;
    };

function readClockPly(
  reader: BitReader,
  previous: [number | null, number | null],
  side: number,
  presenceMode: ClockPresenceMode
): ClockPlyRead {
  if (presenceMode === 'sparse') {
    const present = reader.readBit();
    if (present === null)
      return {
        ok: false,
        code: 'truncated-bitstream',
        message: 'clock presence bit truncated',
      };
    if (present === 0) return { ok: true, ms: null };
  }
  const tick = readNextTick(reader, previous[side] ?? null);
  if (tick === null)
    return {
      ok: false,
      code: 'truncated-bitstream',
      message: 'clock sample truncated',
    };
  if (tick < 0 || tick > MAX_CLOCK_TICK_V1)
    return {
      ok: false,
      code: 'clock-out-of-range',
      message: `decoded clock tick ${String(tick)} is outside 0..${String(MAX_CLOCK_TICK_V1)}`,
    };
  previous[side] = tick;
  return { ok: true, ms: dequantizeClockTick(tick) };
}

export function readQuantizedClocksV1(
  reader: BitReader,
  plyCount: number,
  presenceMode: ClockPresenceMode
): ClockDecodeResult {
  const previous: [number | null, number | null] = [null, null];
  const clocksMs: (number | null)[] = [];
  let sawNull = false;
  for (let ply = 0; ply < plyCount; ply++) {
    const sample = readClockPly(reader, previous, ply & 1, presenceMode);
    if (!sample.ok) return sample;
    if (sample.ms === null) sawNull = true;
    clocksMs.push(sample.ms);
  }
  if (presenceMode === 'sparse' && !sawNull)
    return {
      ok: false,
      code: 'invalid-flags',
      message: 'sparse clock flag set without any null entry',
    };
  return { ok: true, clocksMs };
}
