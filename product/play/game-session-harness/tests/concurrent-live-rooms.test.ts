import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  playThroughPartition,
  restartRace,
  retrySnapshots,
} from '../src/delivery-actions';
import { LIVE_DELIVERY_TARGET } from '../src/live-network-system';
import { networkObservation } from '../src/network-observations';
import { decode } from '../src/network-race';

function openRoom(seed: number, id: string) {
  return LIVE_DELIVERY_TARGET.open({
    seed,
    fidelity: 'in-process',
    input: { id },
    network: null,
    decisions: null,
  });
}

async function runRoom(index: number) {
  await using run = await openRoom(516_400 + index, 'race-' + String(index));
  await run.apply(playThroughPartition, index * 6);
  return run.read((s) => {
    const load = present(s.samples.backlog, 'the spectator backlog');
    const state = present(
      decode(present(networkObservation(s).authority, 'the race')),
      'the final position'
    );
    return { ...load, distance: state.distance, inputs: state.inputs.length };
  });
}

test('concurrent live games isolate seats and recover from a spectator backlog under sustained input', async () => {
  const reports = await Promise.all(
    Array.from({ length: 16 }, (_, i) => runRoom(i))
  );
  for (const report of reports) {
    expect(report.distance).toBeGreaterThanOrEqual(1600);
    expect(report.inputs).toBeGreaterThanOrEqual(80);
    expect(report.snapshots).toBeGreaterThanOrEqual(90);
    expect(report.snapshots).toBeLessThanOrEqual(160);
    expect(report.bytes).toBeLessThanOrEqual(300 * 1024);
    expect(report.peakInFlight).toBeGreaterThan(0);
    expect(report.peakInFlight).toBeLessThanOrEqual(32);
  }
}, 30_000);

test('authority restart preserves committed gameplay and fences controls from the old epoch', async () => {
  await using run = await openRoom(154_018, 'restart');
  await run.apply(restartRace);
  expect(
    await run.read(({ samples }) => samples.prior?.inputs.length)
  ).toBeGreaterThan(0);
});

test('snapshot retries reach only their requester and produce one reply per request', async () => {
  await using run = await openRoom(410_503, 'retries');
  await run.apply(retrySnapshots, 12);
  expect(await run.read(({ samples }) => samples.replies.length)).toBe(12);
});
