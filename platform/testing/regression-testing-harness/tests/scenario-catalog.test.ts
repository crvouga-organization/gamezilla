import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import { scenarioId } from '@platform/deterministic-scenario-shared/scenario';
import { removeTree } from '@platform/fs-server/remove-tree';
import { recordedCatalog } from '@platform/regression-testing-harness/catalog-file';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import {
  catalogConflicts,
  catalogedRegressions,
  scenarioCatalog,
} from '@platform/regression-testing-harness/scenario-catalog';
import { OVERDRAWN, tillTarget } from './till-fixture';

const SOUND = tillTarget('sound');
const TILL = {
  ...SOUND,
  invariants: SOUND.invariants.filter(({ id }) => id.startsWith('till.')),
};

function overdraft(changes: Partial<RegressionCase> = {}): RegressionCase {
  return {
    ...regressionCase({
      id: 'till-owes-money',
      summary: 'Taking more than the till holds put it in debt.',
      invariant: 'till.never-negative',
      issue: null,
      failedAt: 'a'.repeat(40),
      minimumSteps: 1,
      replay: scenarioReplay(OVERDRAWN, 'feedfacefeedface'),
    }),
    ...changes,
  };
}

test('a catalog says what each target performs, checks and protects', () => {
  const { targets, invariants, faults, regressions } = scenarioCatalog(
    [TILL],
    [overdraft()]
  );
  expect(targets['test/till']).toMatchObject({
    system: 'till',
    actions: ['put', 'take'],
    faults: [],
    invariants: ['till.never-negative'],
  });
  expect(invariants['till.never-negative']).toMatchObject({
    contract: 'A till never owes money.',
    basis: 'the fixture itself',
  });
  expect(faults).toEqual([]);
  expect(regressions).toEqual({
    'till-owes-money': {
      target: 'test/till',
      invariant: 'till.never-negative',
      replays: scenarioId(OVERDRAWN),
      minimumSteps: 1,
    },
  });
});

test('the order in which targets are listed does not change their catalog', () => {
  const other = { ...TILL, id: 'test/another-till' };
  const text = (catalog: unknown) => JSON.stringify(catalog);
  expect(text(scenarioCatalog([TILL, other], []))).toBe(
    text(scenarioCatalog([other, TILL], []))
  );
});

test('a superseded case protects nothing any more', () => {
  expect(
    catalogedRegressions([overdraft({ supersededBy: 'another' })])
  ).toEqual({});
});

describe('targets that contradict each other are reported', () => {
  const [claim] = TILL.invariants;
  const catalogs = (contract: string) => [
    scenarioCatalog([TILL], []),
    scenarioCatalog(
      [
        {
          ...TILL,
          id: 'test/other-till',
          invariants: claim === undefined ? [] : [{ ...claim, contract }],
        },
      ],
      []
    ),
  ];

  test('one name for one contract is fine on many targets', () => {
    expect(catalogConflicts(catalogs('A till never owes money.'))).toEqual([]);
  });

  test('one name for two contracts is not', () => {
    expect(catalogConflicts(catalogs('A till is never empty.'))).toEqual([
      'invariant till.never-negative means different things on different targets',
    ]);
  });

  test('one target cannot supply proof for a provisional rule on another', () => {
    const other = scenarioCatalog(
      [
        {
          ...TILL,
          id: 'test/other-till',
          invariants: TILL.invariants.map((rule) => ({
            ...rule,
            trust: 'provisional',
          })),
        },
      ],
      []
    );
    expect(catalogConflicts([scenarioCatalog([TILL], []), other])).toEqual([
      'invariant till.never-negative means different things on different targets',
    ]);
  });

  test('one name for two targets is not', () => {
    const same = scenarioCatalog([TILL], []);
    expect(catalogConflicts([same, same])).toEqual([
      'test/till names 2 targets',
    ]);
  });
});

test('a package that never recorded its catalog has none', () => {
  const folder = mkdtempSync(join(tmpdir(), 'no-catalog-'));
  try {
    expect(recordedCatalog(folder)).toBeNull();
  } finally {
    removeTree(folder);
  }
});
