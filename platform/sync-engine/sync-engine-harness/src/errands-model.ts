import sql from '@platform/sql-shared/sql';
import type { Run } from '@platform/test-runtime-shared/run-types';
import fc from 'fast-check';
import { ERRANDS_SESSION } from './errands';
import type { FaultProfileName } from './fault-profiles';
import { FAULT_PROFILES } from './fault-profiles';
import type { FaultSweepOutcome } from './fault-sweep';
import { runUnderFaultProfile } from './fault-sweep';
import { cutOff } from './offline-convergence-model';
import { addClient, mutate, online } from './regression-actions';
import { netSet, restart } from './regression-random-faults-actions';
import { requiredValue } from './required-value';
import type { SyncHarness } from './scenario-system';

const DEVICES = ['phone', 'laptop', 'tablet'] as const;
const MOST_STEPS = 40;
const LONGEST_WAIT_MS = 180_000;

export type ErrandStep =
  | {
      readonly kind: 'start' | 'amend' | 'refused';
      readonly device: number;
      readonly errand: number;
    }
  | { readonly kind: 'run'; readonly device: number; readonly count: number }
  | {
      readonly kind: 'finish' | 'online' | 'offline' | 'restart';
      readonly device: number;
      readonly errand: number;
    }
  | { readonly kind: 'wait'; readonly ms: number };

export function arbErrandSteps(): fc.Arbitrary<readonly ErrandStep[]> {
  const device = fc.nat(DEVICES.length - 1);
  const step = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant('run' as const),
        device,
        count: fc.integer({ min: 1, max: 5 }),
      }),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constantFrom(
          'start' as const,
          'finish' as const,
          'amend' as const,
          'refused' as const
        ),
        device,
        errand: fc.nat(200),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constantFrom(
          'offline' as const,
          'online' as const,
          'restart' as const
        ),
        device,
        errand: fc.constant(0),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant('wait' as const),
        ms: fc.integer({ min: 1, max: LONGEST_WAIT_MS }),
      }),
    }
  );
  return fc.array(step, { minLength: 4, maxLength: MOST_STEPS });
}

async function heldBookmark(
  s: SyncHarness,
  clientId: string
): Promise<string | null> {
  const db = requiredValue(s.clients.get(clientId), 'errands device').db;
  const [held] = await db.query(sql<{ last_bookmark: string }>`
    SELECT last_bookmark FROM sync_engine_scope_meta
    WHERE last_bookmark IS NOT NULL
  `);
  return held?.last_bookmark ?? null;
}

type Progress = { started: number; readonly offline: Set<string> };

const errandId = (n: number): string => `errand-${n}`;

async function startOne(
  s: Run<SyncHarness>,
  device: string,
  progress: Progress
): Promise<string> {
  const id = errandId(progress.started);
  progress.started += 1;
  await s.apply(mutate, device, 'startErrand', { id, body: `by ${device}` });
  return id;
}

async function changeOne(
  s: Run<SyncHarness>,
  device: string,
  kind: 'finish' | 'amend' | 'refused',
  id: string
): Promise<void> {
  if (kind === 'finish') await s.apply(mutate, device, 'finishErrand', { id });
  else
    await s.apply(
      mutate,
      device,
      kind === 'amend' ? 'amendErrand' : 'serverRejectNote',
      { id, body: `${kind} by ${device}` }
    );
}

async function connectionStep(
  s: Run<SyncHarness>,
  device: string,
  kind: 'offline' | 'online' | 'restart',
  progress: Progress
): Promise<void> {
  if (kind === 'offline') {
    progress.offline.add(device);
    await cutOff(s, device, 'signal');
    return;
  }
  if (kind === 'restart') {
    await s.apply(restart, device, { preserveLocalDb: true });
    if (progress.offline.has(device)) await cutOff(s, device, 'signal');
    return;
  }
  progress.offline.delete(device);
  await s.apply(netSet, device, 'all', 'ok');
  await s.apply(online, device, true);
}

async function performErrandStep(
  s: Run<SyncHarness>,
  step: ErrandStep,
  progress: Progress
): Promise<void> {
  if (step.kind === 'wait') {
    await s.advanceTime(step.ms);
    return;
  }
  const device = requiredValue(DEVICES[step.device], 'errands device');
  if (step.kind === 'run') {
    for (let n = 0; n < step.count; n += 1) {
      const id = await startOne(s, device, progress);
      await changeOne(s, device, 'finish', id);
      await s.advanceTime(LONGEST_WAIT_MS / 2);
    }
    return;
  }
  if (step.kind === 'start') await startOne(s, device, progress);
  else if (
    step.kind === 'finish' ||
    step.kind === 'amend' ||
    step.kind === 'refused'
  ) {
    if (progress.started > 0)
      await changeOne(
        s,
        device,
        step.kind,
        errandId(step.errand % progress.started)
      );
  } else await connectionStep(s, device, step.kind, progress);
}

export type ErrandsOutcome = FaultSweepOutcome & {
  readonly bookmarks: readonly (string | null)[];
};

export async function runErrands(args: {
  readonly profile: FaultProfileName;
  readonly seed: number;
  readonly steps: readonly ErrandStep[];
}): Promise<ErrandsOutcome> {
  const bookmarks: (string | null)[] = [];
  const outcome = await runUnderFaultProfile({
    profile: FAULT_PROFILES[args.profile],
    seed: args.seed,
    args: { sessionQuery: ERRANDS_SESSION },
    body: async ({ s, chaos }) => {
      for (const id of DEVICES)
        await s.apply(addClient, {
          id,
          actorId: 'alice',
          sessionQuery: ERRANDS_SESSION,
        });
      const progress: Progress = { started: 0, offline: new Set() };
      for (const step of args.steps) {
        await chaos();
        await performErrandStep(s, step, progress);
      }
      for (const id of DEVICES) bookmarks.push(await s.read(heldBookmark, id));
    },
  });
  return { ...outcome, bookmarks };
}
