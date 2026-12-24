import { describe, expect, test } from 'bun:test';
import {
  campaignOwnershipProblems,
  campaignTaskProblems,
} from './spec-campaigns';

describe('Quint spec campaigns', () => {
  const campaign = {
    dir: 'apps/stack',
    domain: 'system',
    folder: 'specs/system',
  };
  const scripts = {
    test: 'bun test tests/quint/simulation.test.ts tests/quint/effectiveness.test.ts',
    'test:contract': 'bun test tests/quint/model-checks.test.ts',
  };
  const inputs = [
    '$TURBO_ROOT$/specs/system/**',
    '$TURBO_ROOT$/product/friends/specs/**',
  ];
  const tasks = { test: { inputs }, 'test:contract': { inputs } };

  test('both Verify leaves hash the composed models and their authority', () => {
    expect(
      campaignTaskProblems({
        ...campaign,
        scripts,
        tasks,
        sources: ['product/friends/specs'],
      })
    ).toEqual([]);
    expect(
      campaignTaskProblems({
        ...campaign,
        scripts,
        tasks,
        sources: ['product/friends/specs', 'product/profile/specs'],
      })
    ).toEqual([
      'apps/stack/turbo.json: test inputs must include "$TURBO_ROOT$/product/profile/specs/**"',
      'apps/stack/turbo.json: test:contract inputs must include "$TURBO_ROOT$/product/profile/specs/**"',
    ]);
  });

  test('moving models cannot drop fault sensitivity or symbolic verification', () => {
    expect(
      campaignTaskProblems({
        ...campaign,
        scripts: { test: 'bun test tests/quint/simulation.test.ts' },
        tasks,
        sources: ['product/friends/specs'],
      })
    ).toEqual([
      'apps/stack/package.json: test must run tests/quint/effectiveness.test.ts',
      'apps/stack/package.json: test:contract must run tests/quint/model-checks.test.ts',
    ]);
  });

  test('a campaign cannot shadow another domain runner', () => {
    expect(
      campaignOwnershipProblems(
        [campaign],
        new Map([['system', ['apps/stack']]])
      )
    ).toEqual([]);
    expect(
      campaignOwnershipProblems(
        [campaign],
        new Map([['system', ['apps/stack', 'libs/example']]])
      )
    ).toEqual(['system: a Quint campaign must have exactly one owner']);
  });
});
