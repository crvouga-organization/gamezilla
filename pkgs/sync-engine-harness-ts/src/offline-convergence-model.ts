import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Run } from '@pkgs/harness-root-shared-ts/run-types';
import fc from 'fast-check';
import type { FaultProfileName } from './fault-profiles';
import { FAULT_PROFILES } from './fault-profiles';
import type { FaultScenario, FaultSweepOutcome } from './fault-sweep';
import { runUnderFaultProfile } from './fault-sweep';
import type { WorkloadStep } from './offline-workload';
import { performWorkloadStep, WORKLOAD_NOTES } from './offline-workload';
import { addClient, online } from './regression-actions';
import { netSet, restart } from './regression-random-faults-actions';
import { requiredValue } from './required-value';
import type { SyncHarness } from './scenario-system';

const MODEL_DEVICES = [
  { id: 'phone', actorId: 'alice' },
  { id: 'laptop', actorId: 'bob' },
  { id: 'tablet', actorId: 'alice' },
] as const;

export type ModelWrite = WorkloadStep & { readonly kind: 'append' | 'refused' };

type ConvergenceModel = {
  readonly devices: readonly string[];
  readonly offline: Map<string, 'signal' | 'silent'>;
  readonly writes: ModelWrite[];
};

type ConvergenceReal = {
  readonly scenario: FaultScenario;
};

export type Cmd = fc.AsyncCommand<ConvergenceModel, ConvergenceReal>;

function deviceOf(model: ConvergenceModel, device: number): string {
  assert.positiveInteger(
    model.devices.length,
    'convergence model requires at least one device'
  );
  return requiredValue(
    model.devices[device % model.devices.length],
    'model device'
  );
}

async function write(
  model: ConvergenceModel,
  real: ConvergenceReal,
  step: ModelWrite
): Promise<void> {
  const { s, chaos, ledger } = real.scenario;
  await chaos();
  const n = model.writes.length;
  model.writes.push(step);
  await performWorkloadStep(s, model.devices, step, { n, ledger });
}

function writeCmd(step: ModelWrite): Cmd {
  return {
    check: () => true,
    run: (m, r) => write(m, r, step),
    toString: () => `write(${JSON.stringify(step)})`,
  };
}

function offlineCmd(device: number, mode: 'signal' | 'silent'): Cmd {
  return {
    check: (m) => !m.offline.has(deviceOf(m, device)),
    async run(m, r) {
      const id = deviceOf(m, device);
      m.offline.set(id, mode);
      await cutOff(r.scenario.s, id, mode);
    },
    toString: () => `offline(${device}, ${mode})`,
  };
}

function onlineCmd(device: number): Cmd {
  return {
    check: (m) => m.offline.has(deviceOf(m, device)),
    async run(m, r) {
      const id = deviceOf(m, device);
      m.offline.delete(id);
      await r.scenario.s.apply(netSet, id, 'all', 'ok');
      await r.scenario.s.apply(online, id, true);
    },
    toString: () => `online(${device})`,
  };
}

function restartCmd(device: number): Cmd {
  return {
    check: () => true,
    async run(m, r) {
      const id = deviceOf(m, device);
      await r.scenario.s.apply(restart, id, { preserveLocalDb: true });
      const mode = m.offline.get(id);
      if (mode !== undefined) await cutOff(r.scenario.s, id, mode);
    },
    toString: () => `restart(${device})`,
  };
}

function waitCmd(ms: number): Cmd {
  return {
    check: () => true,
    async run(_m, r) {
      await r.scenario.chaos();
      await r.scenario.s.advanceTime(ms);
    },
    toString: () => `wait(${ms})`,
  };
}

export async function cutOff(
  s: Run<SyncHarness>,
  id: string,
  mode: 'signal' | 'silent'
): Promise<void> {
  if (mode === 'signal') await s.apply(online, id, false);
  else await s.apply(netSet, id, 'all', 'down');
}

const MAX_WAIT_MS = 30_000;

export function arbConvergenceCommands(
  devices: number
): fc.Arbitrary<Iterable<Cmd>> {
  const device = fc.nat(devices - 1);
  return fc.commands(
    [
      fc
        .record({ device, note: fc.nat(WORKLOAD_NOTES - 1) })
        .map((w) => writeCmd({ kind: 'append', ...w })),
      device.map((d) => writeCmd({ kind: 'refused', device: d })),
      fc
        .tuple(device, fc.constantFrom('signal' as const, 'silent' as const))
        .map(([d, mode]) => offlineCmd(d, mode)),
      device.map((d) => onlineCmd(d)),
      device.map((d) => restartCmd(d)),
      fc.integer({ min: 1, max: MAX_WAIT_MS }).map((ms) => waitCmd(ms)),
    ],
    { maxCommands: 24 }
  );
}

export async function openModelDevices(
  s: Run<SyncHarness>,
  count: number
): Promise<string[]> {
  const devices = MODEL_DEVICES.slice(0, count);
  for (const d of devices) {
    await s.apply(addClient, { id: d.id, actorId: d.actorId });
  }
  return devices.map((d) => d.id);
}

export async function runConvergenceModel(args: {
  readonly profile: FaultProfileName;
  readonly seed: number;
  readonly devices: number;
  readonly commands: Iterable<Cmd>;
}): Promise<{ outcome: FaultSweepOutcome; writes: readonly ModelWrite[] }> {
  const writes: ModelWrite[] = [];
  const outcome = await runUnderFaultProfile({
    profile: FAULT_PROFILES[args.profile],
    seed: args.seed,
    body: async (scenario) => {
      const devices = await openModelDevices(scenario.s, args.devices);
      const model: ConvergenceModel = {
        devices,
        offline: new Map(),
        writes,
      };
      await fc.asyncModelRun(
        () => ({ model, real: { scenario } }),
        args.commands
      );
    },
  });
  return { outcome, writes };
}

function runOnlineReference(args: {
  readonly seed: number;
  readonly devices: number;
  readonly writes: readonly ModelWrite[];
}): Promise<FaultSweepOutcome> {
  return new Promise<FaultSweepOutcome>((resolve) => {
    resolve(
      runUnderFaultProfile({
        profile: FAULT_PROFILES.reliable,
        seed: args.seed,
        body: async ({ s, ledger }) => {
          const devices = await openModelDevices(s, args.devices);
          for (const [n, step] of args.writes.entries()) {
            await performWorkloadStep(s, devices, step, { n, ledger });
          }
        },
      })
    );
  });
}

type Workload = Parameters<typeof runOnlineReference>[0];

function expectedNotes({
  devices,
  writes,
}: Workload): Record<string, string[]> {
  assert.positiveInteger(
    devices,
    'convergence workload requires at least one device'
  );
  const expected: Record<string, string[]> = {};
  for (const [n, step] of writes.entries()) {
    if (step.kind === 'refused') continue;
    const device = requiredValue(
      MODEL_DEVICES[step.device % devices],
      'model device'
    );
    const key = 'shared-' + String(step.note);
    (expected[key] ??= []).push('<' + device.id + '#' + String(n) + '>');
  }
  for (const values of Object.values(expected)) values.sort();
  return expected;
}

function matchesNotes(
  notes: Readonly<Record<string, string>>,
  expected: Record<string, string[]>
): boolean {
  if (Object.keys(notes).length !== Object.keys(expected).length) return false;
  for (const [key, pieces] of Object.entries(expected)) {
    const body = notes[key];
    if (body === undefined) return false;
    const tokens = body.match(/<[^<>]+>/g) ?? [];
    if (tokens.join('') !== body || tokens.sort().join('') !== pieces.join(''))
      return false;
  }
  return true;
}

export function divergentNodes(
  actual: Pick<FaultSweepOutcome, 'notes'>,
  workload: Workload
): string[] {
  const expected = expectedNotes(workload);
  const nodes = [
    'server',
    ...MODEL_DEVICES.slice(0, workload.devices).map((d) => d.id),
  ];
  const missing = nodes.filter((node) => !Object.hasOwn(actual.notes, node));
  for (const [node, notes] of Object.entries(actual.notes)) {
    if (!nodes.includes(node) || !matchesNotes(notes, expected))
      missing.push(node);
  }
  return missing.sort();
}

export function onlineConformance() {
  const verified = new Set<string>();
  return async (workload: Workload): Promise<void> => {
    const key = JSON.stringify(workload);
    if (verified.has(key)) return;
    const reference = await runOnlineReference(workload);
    const failures = [
      ...reference.violations,
      ...divergentNodes(reference, workload),
    ];
    if (failures.length)
      throw new Error(
        'Online reference violated the write model: ' + failures.join(', ')
      );
    if (verified.size < 200) verified.add(key);
  };
}
