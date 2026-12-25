import { describe, expect, test } from 'bun:test';
import type { RunsAtFidelities } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import { scenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ExplorationCorpusEntry } from '@platform/exploratory-testing-shared/exploration-corpus';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import type {
  ComparisonChoices,
  KeptScenario,
} from '../src/planned-comparisons';
import { plannedComparisons } from '../src/planned-comparisons';

const JOURNEY: RunsAtFidelities = {
  id: 'journeys/app',
  fidelities: ['in-process', 'localhost'],
  gaps: {
    localhost: {
      actions: { restartServer: 'the local stack cannot restart one server' },
      observations: {},
      noise: {},
      network: 'the browser’s network cannot be steered',
      time: null,
    },
  },
};
const ROOM: RunsAtFidelities = {
  id: 'services/room',
  fidelities: ['in-process'],
  gaps: {},
};

function scenario(target: string, seed: number, action = 'open'): Scenario {
  return {
    target,
    fidelity: 'in-process',
    seed,
    input: null,
    network: null,
    steps: [{ action, args: [] }],
    decisions: null,
  };
}

function kept(count: number, of = JOURNEY.id, action = 'open') {
  return Array.from(
    { length: count },
    (_, at): KeptScenario => ({
      key: `${of} ${action} ${String(at)}`,
      replay: scenarioReplay(scenario(of, at, action), null),
    })
  );
}

function corpusOf(count: number, of = JOURNEY.id, action = 'open') {
  return Array.from(
    { length: count },
    (_, at): ExplorationCorpusEntry => ({
      id: `${action}-${String(at)}`,
      scenario: scenario(of, 1_000 + at, action),
      features: [],
    })
  );
}

function plan(changes: Partial<ComparisonChoices>) {
  return plannedComparisons({
    targets: [JOURNEY, ROOM],
    findings: [],
    cases: [],
    corpus: [],
    turn: 0,
    ...changes,
  });
}

describe('which scenarios are compared', () => {
  test('open findings come first and never take all the time', () => {
    const planned = plan({ findings: kept(30), cases: kept(3), turn: 5 });
    expect(planned.map(({ source }) => source)).toEqual([
      ...Array.from({ length: 8 }, () => 'finding' as const),
      ...Array.from({ length: 3 }, () => 'regression case' as const),
    ]);
  });

  test('a target without a real stack is left out', () => {
    expect(
      plan({
        findings: kept(1, ROOM.id),
        cases: kept(1, ROOM.id),
        corpus: corpusOf(1, ROOM.id),
      })
    ).toEqual([]);
  });

  test('a finding that cannot be performed there is still planned, so its issue says why', () => {
    const planned = plan({
      findings: kept(1, JOURNEY.id, 'restartServer'),
      cases: kept(1, JOURNEY.id, 'restartServer'),
      corpus: corpusOf(1, JOURNEY.id, 'restartServer'),
    });
    expect(planned.map(({ source }) => source)).toEqual(['finding']);
  });

  test('regression cases and typical scenarios take turns', () => {
    const planned = plan({ cases: kept(2), corpus: corpusOf(3) });
    expect(planned.map(({ source }) => source)).toEqual([
      'regression case',
      'corpus',
      'regression case',
      'corpus',
      'corpus',
    ]);
  });
});

test('every regression case gets its turn, however many there are', () => {
  assertProperty(
    'comparison turns',
    fc.property(
      fc.integer({ min: 0, max: 80 }),
      fc.integer({ min: 0, max: 80 }),
      fc.nat({ max: 400 }),
      (cases, corpus, turn) => {
        const seen = new Set<string>();
        for (let day = turn; day < turn + 14; day++) {
          const planned = plan({
            cases: kept(cases),
            corpus: corpusOf(corpus),
            turn: day,
          });
          expect(planned.length).toBeLessThanOrEqual(24);
          expect(new Set(planned.map(({ key }) => key)).size).toBe(
            planned.length
          );
          for (const { key, source } of planned)
            if (source === 'regression case') seen.add(key);
        }
        expect(seen.size).toBe(cases);
      }
    ),
    { numRuns: 60 }
  );
});
