import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import type { Mutant } from '../src/mutant';
import { DEFECT_KINDS } from '../src/mutant';
import { placeMutants, shareOf } from '../src/mutant-places';
import { mutantPool, scriptedMutants, usablePool } from '../src/mutant-pool';
import { REPRESENTATIVE_MUTANTS } from '../src/representative-mutants';

const FILE = 'libs/purse-shared-ts/src/purse.ts';
const SOURCE = 'export const spend = (have, cost) => have - cost;';

function mutant(changes: Partial<Mutant>): Mutant {
  return {
    id: 'purse/spends-nothing',
    kind: 'wrong rule',
    file: FILE,
    find: 'have - cost',
    replace: 'have',
    breaks: 'specs/purse.feature: spending takes money',
    ...changes,
  };
}

test('every planted defect of this repository still fits its module', async () => {
  const { mutants, problems } = await mutantPool();
  expect(problems).toEqual([]);
  expect(mutants.length).toBeGreaterThan(REPRESENTATIVE_MUTANTS.length);
});

test('two to five of our own defects stand for each kind the games do not show', () => {
  const kinds = Map.groupBy(REPRESENTATIVE_MUTANTS, ({ kind }) => kind);
  expect([...kinds.keys()].toSorted()).toEqual(
    DEFECT_KINDS.filter((kind) => kind !== 'wrong rule').toSorted()
  );
  for (const members of kinds.values()) {
    expect(members.length).toBeGreaterThanOrEqual(2);
    expect(members.length).toBeLessThanOrEqual(5);
  }
});

test('each of our own defects names a contract that exists', () => {
  const missing = REPRESENTATIVE_MUTANTS.filter(
    ({ breaks }) => !existsSync(join(REPOSITORY, breaks.split(': ')[0] ?? ''))
  );
  expect(missing).toEqual([]);
});

test('a defect whose text is missing, repeated, unchanged or listed twice is a problem', () => {
  const { mutants, problems } = usablePool(
    [
      mutant({}),
      mutant({}),
      mutant({ id: 'gone', find: 'have + cost' }),
      mutant({ id: 'repeated', find: 'cost' }),
      mutant({ id: 'unchanged', replace: 'have - cost' }),
      mutant({ id: 'no-file', file: 'libs/none-shared-ts/src/none.ts' }),
    ],
    (file) => (file === FILE ? SOURCE : null)
  );
  expect(mutants.map(({ id }) => id)).toEqual(['purse/spends-nothing']);
  expect(problems).toEqual([
    'purse/spends-nothing: its id is taken',
    `gone: the text it replaces occurs 0 times in ${FILE}`,
    `repeated: the text it replaces occurs 2 times in ${FILE}`,
    'unchanged: it changes nothing',
    'no-file: libs/none-shared-ts/src/none.ts does not exist',
  ]);
});

test('a list of scripted defects that cannot be read is a problem', () => {
  const path = 'product/games/pong/pong-shared/tests/scripted-mutants.ts';
  const readable = {
    id: 'spends-nothing',
    file: 'product/games/pong/pong-shared/src/pong-state.ts',
    find: 'have - cost',
    replace: 'have',
    test: 'tests/purse.test.ts',
    evidence: /spending takes money/,
  };
  expect(scriptedMutants(path, {}).problems).toEqual([
    `${path} exports no mutants`,
  ]);
  const { mutants, problems } = scriptedMutants(path, {
    poolId: 'pong-shared-ts',
    purseCampaign: { mutants: [readable, { ...readable, file: 'purse.ts' }] },
  });
  expect(mutants).toMatchObject([
    {
      id: 'pong-shared-ts/spends-nothing',
      breaks:
        'product/games/pong/pong-shared/tests/purse.test.ts: spending takes money',
    },
  ]);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain('mutant 1 is not readable');
});

test('the closest targets come first and a module without a target is named', () => {
  const targets = [
    {
      id: 'services/market',
      group: 'services',
      sources: ['libs/purse-shared-ts', 'libs/market-shared-ts'],
    },
    {
      id: 'services/purse',
      group: 'services',
      sources: ['libs/purse-shared-ts'],
    },
    {
      id: 'journeys/shop',
      group: 'journeys',
      sources: ['libs/purse-shared-ts', 'libs/market-shared-ts', 'libs/shop'],
    },
  ];
  const lost = mutant({ id: 'lost', file: 'pkgs/lost-shared-ts/src/lost.ts' });
  const pool = [mutant({}), lost];
  expect(placeMutants(pool, targets, [])).toEqual({
    uncovered: { [lost.file]: ['lost'] },
    placed: [
      {
        mutant: mutant({}),
        places: [
          { group: 'services', targets: ['services/purse', 'services/market'] },
          { group: 'journeys', targets: ['journeys/shop'] },
        ],
      },
    ],
  });
  expect(placeMutants(pool, targets, ['journeys/']).placed).toMatchObject([
    { places: [{ group: 'journeys' }] },
  ]);
});

test('every planted defect belongs to exactly one shard', () => {
  const placed = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
    mutant: mutant({ id }),
    places: [],
  }));
  const shares = [1, 2, 3].map((index) => shareOf(placed, [index, 3]));
  expect(
    shares.map(({ own }) => own.map((one) => one.mutant.id).join(''))
  ).toEqual(['ad', 'be', 'c']);
  for (const { own, others } of shares)
    expect(own.length + others.length).toBe(placed.length);
});

test('a relocated scripted pool keeps the identifier in recorded evidence', () => {
  const path = 'product/games/pong/pong-shared/tests/scripted-mutants.ts';
  const campaign = {
    mutants: [
      {
        id: 'spends-nothing',
        file: 'product/games/pong/pong-shared/src/pong-state.ts',
        find: 'have - cost',
        replace: 'have',
        test: 'tests/pong-state.test.ts',
        evidence: /spending takes money/,
      },
    ],
  };
  expect(scriptedMutants(path, { campaign }).problems).toEqual([
    `${path} exports no poolId`,
  ]);
  const { mutants, problems } = scriptedMutants(path, {
    poolId: 'pong-shared-ts',
    campaign,
  });
  expect(problems).toEqual([]);
  expect(mutants).toMatchObject([
    {
      id: 'pong-shared-ts/spends-nothing',
      breaks:
        'product/games/pong/pong-shared/tests/pong-state.test.ts: spending takes money',
    },
  ]);
});
