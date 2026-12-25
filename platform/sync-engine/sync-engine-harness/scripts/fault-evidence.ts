// @io-wall-ok filesystem process

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FaultProfileName } from '@platform/sync-engine-harness/fault-profiles';
import { FAULT_PROFILE_NAMES } from '@platform/sync-engine-harness/fault-profiles';
import {
  DEVICES,
  sweepOnce,
} from '@platform/sync-engine-harness/offline-sweep';
import { seededWorkload } from '@platform/sync-engine-harness/offline-workload';
import { renderFaultEvidence } from '@platform/ui-evidence-server/faults';

type ProfileSummary = {
  readonly profile: FaultProfileName;
  readonly runs: number;
  readonly moves: number;
  readonly writes: number;
  readonly failingSeeds: readonly number[];
  readonly maxConvergedAfterMs: number;
};

function intArg(name: string, fallback: number): number {
  const at = process.argv.indexOf(name);
  const raw = at >= 0 ? Number(process.argv[at + 1]) : fallback;
  return Number.isInteger(raw) && raw > 0 ? raw : fallback;
}

const MAX_STEPS = intArg('--steps', 14);

async function summarize(
  profile: FaultProfileName,
  seeds: number
): Promise<ProfileSummary> {
  let moves = 0;
  let writes = 0;
  let maxConvergedAfterMs = 0;
  const failingSeeds: number[] = [];
  for (let seed = 1; seed <= seeds; seed += 1) {
    const steps = seededWorkload(seed, DEVICES.length, MAX_STEPS);
    const outcome = await sweepOnce(profile, seed, steps);
    moves += outcome.moves.length;
    writes += outcome.writes;
    if (outcome.violations.length > 0) failingSeeds.push(seed);
    maxConvergedAfterMs = Math.max(
      maxConvergedAfterMs,
      outcome.convergedAfterMs ?? 0
    );
  }
  return {
    profile,
    runs: seeds,
    moves,
    writes,
    failingSeeds,
    maxConvergedAfterMs,
  };
}

const seeds = intArg('--seeds', 200);
const rows: ProfileSummary[] = [];
for (const profile of FAULT_PROFILE_NAMES) {
  rows.push(await summarize(profile, seeds));
}
const out = join(import.meta.dir, '..', '.cache', 'fault-evidence');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'summary.json'), `${JSON.stringify(rows, null, 2)}\n`);
writeFileSync(join(out, 'chart.svg'), renderFaultEvidence(rows));
for (const r of rows) {
  process.stdout.write(
    `${r.profile}\truns=${r.runs}\tmoves=${r.moves}\twrites=${r.writes}\tfailing=${r.failingSeeds.length}\tmaxConvergeMs=${r.maxConvergedAfterMs}\n`
  );
}
