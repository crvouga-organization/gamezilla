import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  audioQualityViolations,
  decodeMonoPcm,
  hasFfmpegBin,
  measureAudioFile,
  sha256Bytes,
} from '../scripts/audio-process';
import { parseLockfile } from '../scripts/lockfile';
import { measureCommittedBytes } from '../scripts/reconciler-fs';

const SHARED_ROOT = path.resolve(
  import.meta.dir,
  '../../../../platform/sounds/sounds-shared'
);

function id3v2PayloadOffset(bytes: Uint8Array): number {
  const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  if (!isId3) return 0;
  if (bytes.length < 10) return -1;
  const tagSize =
    ((bytes[6] ?? 0) << 21) |
    ((bytes[7] ?? 0) << 14) |
    ((bytes[8] ?? 0) << 7) |
    (bytes[9] ?? 0);
  return 10 + tagSize;
}

function hasValidMp3Header(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const offset = id3v2PayloadOffset(bytes);
  if (offset < 0) return false;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  return b0 === 0xff && b1 !== undefined && (b1 & 0xe0) === 0xe0;
}

async function measureOverlapPeak(
  relPaths: readonly string[]
): Promise<number> {
  const buffers = await Promise.all(
    relPaths.map((rel) => decodeMonoPcm(path.join(SHARED_ROOT, rel)))
  );
  const mixLength = Math.min(...buffers.map((b) => b.length));
  let peak = 0;
  for (let i = 0; i < mixLength; i += 1) {
    let sum = 0;
    for (const buf of buffers) sum += (buf[i] ?? 0) * 0.5;
    const abs = Math.abs(sum);
    if (abs > peak) peak = abs;
  }
  return peak;
}

async function verifyLockedMp3Integrity(
  lockfile: NonNullable<ReturnType<typeof parseLockfile>>
): Promise<number> {
  const jobs = Object.entries(lockfile.sounds).flatMap(([id, family]) =>
    family.slots.map((slot) => ({ id, preset: family.preset, slot }))
  );
  for (const job of jobs) {
    const bytes = new Uint8Array(
      await readFile(path.join(SHARED_ROOT, job.slot.finalPath))
    );
    expect(sha256Bytes(bytes)).toBe(job.slot.finalSha256);
    expect(hasValidMp3Header(bytes)).toBe(true);
    expect(audioQualityViolations(job.slot, job.preset)).toEqual([]);
  }
  return jobs.length;
}

async function verifyDecodedPcm(
  lockfile: NonNullable<ReturnType<typeof parseLockfile>>
): Promise<void> {
  const jobs = Object.entries(lockfile.sounds).flatMap(([id, family]) =>
    family.slots.map((slot) => ({ id, preset: family.preset, slot }))
  );
  const batchCount = Math.ceil(jobs.length / 8);
  for (let b = 0; b < batchCount; b += 1) {
    const batch = jobs.slice(b * 8, (b + 1) * 8);
    const results = await Promise.all(
      batch.map(async (job) => ({
        id: job.id,
        slot: job.slot.slot,
        violations: audioQualityViolations(
          await measureAudioFile(path.join(SHARED_ROOT, job.slot.finalPath)),
          job.preset
        ),
      }))
    );
    for (const res of results) {
      expect(res).toEqual({ id: res.id, slot: res.slot, violations: [] });
    }
  }
}

describe('real rendered audio asset verification', () => {
  test('every committed MP3 verifies binary integrity, loudness/peak bounds, and decoded PCM when ffmpeg is available', async () => {
    const lockText = await readFile(
      path.join(SHARED_ROOT, 'sounds.lock.json'),
      'utf8'
    );
    const lockfile = parseLockfile(lockText);
    expect(lockfile).not.toBeNull();
    if (lockfile === null) return;

    const slotCount = await verifyLockedMp3Integrity(lockfile);
    expect(slotCount).toBeGreaterThanOrEqual(100);

    if (hasFfmpegBin()) {
      await verifyDecodedPcm(lockfile);
      const peak = await measureOverlapPeak([
        'assets/tabletop-oak-capture/1.mp3',
        'assets/motif-check/1.mp3',
        'assets/motif-victory/1.mp3',
        'assets/ambience-ocean/1.mp3',
      ]);
      expect(peak).toBeLessThanOrEqual(1.0);
    }

    const bytes = await measureCommittedBytes(SHARED_ROOT, lockfile);
    expect(bytes.shippingBytes).toBeGreaterThan(0);
    expect(bytes.shippingBytes).toBeLessThan(3_000_000);
    expect(bytes.committedBytes).toBeLessThan(8_000_000);
  }, 30_000);
});
