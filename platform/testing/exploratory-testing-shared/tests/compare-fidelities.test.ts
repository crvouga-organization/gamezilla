import { describe, expect, test } from 'bun:test';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import type {
  Scenario,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { FidelityComparison } from '@platform/exploratory-testing-shared/compare-fidelities';
import { compareFidelities } from '@platform/exploratory-testing-shared/compare-fidelities';
import { findingArtifact } from '@platform/exploratory-testing-shared/finding-artifact';
import type { Defect } from './shared-tally';
import { tallyTarget } from './shared-tally-target';

type Trust = ScenarioTarget['invariants'][number]['trust'];
type Stage = {
  readonly simulation: Defect | null;
  readonly street: readonly (Defect | null)[];
  readonly trust?: Trust;
  readonly gaps?: ScenarioTarget['gaps'];
  readonly unsupported?: Readonly<Record<string, string>>;
};

const TAP: ScenarioStep = { action: 'add', args: ['ann', 3] };
const RESTART: ScenarioStep = { action: 'restartServer', args: [] };
const PROVENANCE = {
  sha: 'a'.repeat(40),
  at: '2026-12-22T00:00:00.000Z',
  campaign: 'test',
  runtime: 'bun',
  synthetic: true,
} as const;

function onStage({ simulation, street, trust, gaps = {}, unsupported }: Stage) {
  const base = tallyTarget(simulation);
  const played = { street: 0 };
  const target: ScenarioTarget = {
    ...base,
    id: 'test/two-stages',
    fidelities: ['in-process', 'localhost'],
    gaps,
    invariants: base.invariants.map((spec) => ({
      ...spec,
      trust: trust ?? spec.trust,
    })),
    play: async (setup, drive, limits) => {
      if (setup.fidelity === 'in-process')
        return base.play(setup, drive, limits);
      const defect = street[Math.min(played.street, street.length - 1)] ?? null;
      played.street += 1;
      const result = await tallyTarget(defect).play(setup, drive, limits);
      return { ...result, unsupported };
    },
  };
  return { target, played };
}

async function compared(
  stage: Stage,
  steps: readonly ScenarioStep[] = [TAP, TAP],
  decisions: Scenario['decisions'] = null
): Promise<FidelityComparison & { readonly runs: number }> {
  const { target, played } = onStage(stage);
  const simulated = await target.play(
    { fidelity: 'in-process', seed: 1, input: null, network: null, decisions },
    async (session) => {
      for (const step of steps) await session.perform(step);
    },
    null
  );
  const comparison = await compareFidelities({
    target,
    simulated: {
      ...simulated,
      scenario: { ...simulated.scenario, decisions },
    },
    fidelity: 'localhost',
    limits: null,
  });
  return { ...comparison, runs: played.street };
}

test('two fidelities that both keep every contract agree', async () => {
  expect(await compared({ simulation: null, street: [null] })).toMatchObject({
    verdict: 'agrees',
    runs: 1,
    judgement: null,
    finding: null,
  });
});

describe('a simulated failure that also happens closer to production', () => {
  test('is a product bug when the contract is proven', async () => {
    const both = { simulation: 'wrong-sum', street: ['wrong-sum'] } as const;
    expect(await compared({ ...both, trust: 'proven' })).toMatchObject({
      verdict: 'reproduced',
      attempts: 1,
      reproduced: 1,
      judgement: { finding: 'product-bug' },
      finding: null,
    });
  });

  test('stays unconfirmed when the contract itself may be wrong', async () => {
    const { judgement } = await compared({
      simulation: 'wrong-sum',
      street: ['wrong-sum'],
    });
    expect(judgement?.finding).toBe('unconfirmed');
    expect(judgement?.reasons[0]).toContain('the simulation is not the cause');
  });
});

describe('a simulated failure that does not happen closer to production', () => {
  const only = { simulation: 'wrong-sum', street: [null] } as const;

  test('is a discrepancy, not a simulator bug, after two runs', async () => {
    expect(await compared(only)).toMatchObject({
      verdict: 'differs',
      attempts: 2,
      reproduced: 0,
      judgement: { finding: 'fidelity-discrepancy' },
      finding: null,
    });
  });

  test('says nothing when it needs a chosen order of events', async () => {
    const chosen = {
      schedule: { rest: 'first', picks: [{ at: 1, index: 1 }] },
    } as const;
    expect(await compared(only, undefined, chosen)).toMatchObject({
      verdict: 'inconclusive',
      judgement: null,
      runs: 1,
    });
  });
});

describe('a failure that only happens closer to production', () => {
  test('becomes a finding of its own once it happened twice', async () => {
    const { verdict, finding } = await compared({
      simulation: null,
      street: ['wrong-sum'],
    });
    expect(verdict).toBe('differs');
    if (finding === null) throw new Error('a discrepancy is a finding');
    expect(finding.classification.finding).toBe('fidelity-discrepancy');
    const artifact = findingArtifact(finding, PROVENANCE);
    expect(readReplay(artifact).scenario.fidelity).toBe('localhost');
    expect(artifact.report).toMatchObject({
      mechanisms: ['model-based', 'fault-injection', 'cross-fidelity'],
      discovery: { strategy: 'cross-fidelity' },
      confirmation: { attempts: 2, reproduced: 2 },
    });
  });

  test('is inconclusive when a second run ends differently', async () => {
    expect(
      await compared({ simulation: null, street: ['wrong-sum', null] })
    ).toMatchObject({ verdict: 'inconclusive', attempts: 2, finding: null });
  });
});

describe('what cannot be compared is said, not guessed', () => {
  const gaps: ScenarioTarget['gaps'] = {
    localhost: {
      actions: { restartServer: 'the server is not ours to restart' },
      observations: { 'tally.adds-up': 'the log is out of sight' },
      noise: { RangeError: 'a busy machine' },
      network: null,
      time: null,
    },
  };

  test('a missing command or an invariant out of sight is unsupported and not played', async () => {
    expect(
      await compared({ simulation: null, street: [null], gaps }, [RESTART])
    ).toMatchObject({
      verdict: 'unsupported',
      reason: 'restartServer: the server is not ours to restart',
      runs: 0,
    });
    expect(
      await compared({ simulation: 'wrong-sum', street: [null], gaps })
    ).toMatchObject({ verdict: 'unsupported', runs: 0 });
  });

  test('a crash there says nothing about a contract', async () => {
    const ten = Array.from({ length: 6 }, () => TAP);
    expect(
      await compared({ simulation: null, street: ['crashes-at-ten'] }, ten)
    ).toMatchObject({ verdict: 'inconclusive', finding: null });
  });

  test('a recording the simulation cannot play is not compared', async () => {
    expect(
      await compared({ simulation: null, street: [null] }, [
        { action: 'fly', args: [] },
      ])
    ).toMatchObject({ verdict: 'inconclusive', runs: 0 });
  });
});

test('a runtime missing the observation cannot contradict a simulated failure', async () => {
  expect(
    await compared({
      simulation: 'wrong-sum',
      street: [null],
      unsupported: { 'tally.adds-up': 'runtime lacks trace' },
    })
  ).toMatchObject({
    verdict: 'unsupported',
    reason: 'tally.adds-up: runtime lacks trace',
    runs: 1,
  });
});
