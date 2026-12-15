import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  audioQualityViolations,
  decodeMonoPcm,
  measureAudioFile,
} from '../scripts/audio-process';
import { parseLockfile } from '../scripts/lockfile';
import { measureCommittedBytes } from '../scripts/reconciler-fs';

const SHARED_ROOT = path.resolve(import.meta.dir, '../../sounds-shared-ts');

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

async function verifyAllSlots(
  lockfile: NonNullable<ReturnType<typeof parseLockfile>>
): Promise<number> {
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
  return jobs.length;
}

describe('real rendered audio asset verification', () => {
  test('every committed MP3 decodes cleanly with bounded loudness/peak and safe overlap peak', async () => {
    const lockText = await readFile(
      path.join(SHARED_ROOT, 'sounds.lock.json'),
      'utf8'
    );
    const lockfile = parseLockfile(lockText);
    expect(lockfile).not.toBeNull();
    if (lockfile === null) return;

    const slotCount = await verifyAllSlots(lockfile);
    expect(slotCount).toBeGreaterThanOrEqual(100);

    const peak = await measureOverlapPeak([
      'assets/tabletop-oak-capture/1.mp3',
      'assets/motif-check/1.mp3',
      'assets/motif-victory/1.mp3',
      'assets/ambience-ocean/1.mp3',
    ]);
    expect(peak).toBeLessThanOrEqual(1.0);

    const bytes = await measureCommittedBytes(SHARED_ROOT, lockfile);
    expect(bytes.shippingBytes).toBeGreaterThan(0);
    expect(bytes.shippingBytes).toBeLessThan(3_000_000);
    expect(bytes.committedBytes).toBeLessThan(8_000_000);
  }, 30_000);
});
