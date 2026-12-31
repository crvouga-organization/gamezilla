import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import { readExplorationInput } from '@product/exploratory-testing-harness/exploration-input';
import { exploreLane } from '@product/exploratory-testing-harness/exploration-lane';
import {
  type LaneReport,
  readLaneReport,
} from '@product/exploratory-testing-harness/exploration-report';
import fc from 'fast-check';

const LEAKY_PURSE = propertyTarget<number>({
  id: 'services/purse',
  title: 'A purse holds what was put in it',
  domain: 'persistence',
  sources: ['platform/db/purse-shared'],
  mechanisms: ['property-based'],
  input: fc.nat({ max: 10_000 }),
  isInput: (value): value is number => typeof value === 'number',
  invariants: [
    {
      id: 'purse.keeps-coins',
      contract: 'A purse never loses a coin.',
      domain: 'persistence',
      guarantee: 'safety',
      scope: 'one purse',
      timing: 'closed',
      severity: 'high',
      evidence: 'the number of coins put in and taken out',
      basis: 'specs/purse/purse.feature',
      needs: [],
      trust: 'provisional',
      check: (coins) => {
        if (coins >= 100) throw new Error('the purse lost a coin');
      },
    },
  ],
});

export async function leakyPurseLane(input: unknown): Promise<LaneReport> {
  let now = Date.parse('2026-12-22T10:30:00.000Z');
  const report = await exploreLane(
    {
      lane: 's1l1r1',
      group: 'services',
      targets: [LEAKY_PURSE],
      candidates: [],
      input: { ...readExplorationInput(input), minutes: 0.05 },
      runtime: 'bun-test',
      synthetic: false,
    },
    {
      clock: { now: () => (now += 1) },
      timers: {
        setTimeout: () => 0,
        clearTimeout: () => undefined,
        setInterval: () => 0,
        clearInterval: () => undefined,
      },
      stopRequested: () => false,
      started: () => undefined,
      save: () => undefined,
    }
  );
  return readLaneReport(JSON.parse(JSON.stringify(report)));
}
