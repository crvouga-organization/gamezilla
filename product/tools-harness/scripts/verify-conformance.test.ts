import { describe, expect, test } from 'bun:test';
import { REQUIREMENTS } from '@platform/conformance-shared/manifest';

import { EVIDENCE_MAP, RELEASE_GATE_TASKS } from '../conformance/evidence-map';
import { verdictsFromPlan } from '../conformance/gate-verdicts';
import { reachableVerifyTasks } from '../conformance/gating-tasks';
import { LINES } from '../conformance/lines';
import type { RunPlan } from './turbo-preflight';

describe('reachableTasks', () => {
  const tasks = {
    '@product/tools-harness#ci:specs': {
      dependsOn: ['@product/tools-harness#tc'],
    },
    lint: { dependsOn: ['tc'] },
    tc: { dependsOn: ['^src'] },
    '//#deploy': { dependsOn: ['health'] },
  };
  const scripts = new Map([
    ['@apps/web', new Set(['lint', 'tc', 'verify:bundle'])],
    ['@product/tools-harness', new Set(['lint', 'tc'])],
    ['@product/ui', new Set(['tc'])],
  ]);

  test('expands bare names to every package that has the script, and follows deps', () => {
    const reached = reachableVerifyTasks(tasks, scripts, [
      'lint',
      '@apps/web#verify:bundle',
      '@product/tools-harness#ci:specs',
    ]);
    expect([...reached].sort()).toEqual(
      [
        '@product/tools-harness#ci:specs',
        '@product/tools-harness#tc',
        'lint',
        '@apps/web#lint',
        '@product/tools-harness#lint',
        '@apps/web#tc',
        '@apps/web#verify:bundle',
        'src',
      ].sort()
    );
  });

  test('never reaches what only another root depends on', () => {
    expect(reachableVerifyTasks(tasks, scripts, ['lint']).has('health')).toBe(
      false
    );
  });
});

describe('the evidence map', () => {
  test('feeds exactly the report lines', () => {
    expect(Object.keys(EVIDENCE_MAP.lines).sort()).toEqual(
      Object.keys(LINES).sort()
    );
  });

  test('maps every known readiness requirement to report lines that exist', () => {
    for (const requirement of REQUIREMENTS) {
      const proofs = EVIDENCE_MAP['production readiness'][requirement] ?? [];
      expect({ requirement, empty: proofs.length === 0 }).toEqual({
        requirement,
        empty: false,
      });
      for (const proof of proofs) {
        expect('line' in proof && Object.hasOwn(LINES, proof.line)).toBe(true);
      }
    }
  });

  test('the release-gates line is fed by every gate verification', () => {
    expect(EVIDENCE_MAP.lines['release-gates']).toEqual(
      RELEASE_GATE_TASKS.map((task) => ({ task }))
    );
    expect(RELEASE_GATE_TASKS).toContain('tc');
  });
});

function plan(tasks: readonly (readonly [string, boolean])[]): RunPlan {
  const planned = tasks.map(([taskId, hit]) => ({
    taskId,
    hash: taskId,
    hit,
    source: hit ? ('LOCAL' as const) : null,
    dependencies: [],
  }));
  return {
    tasks: planned,
    toExecute: planned.filter((t) => !t.hit),
    remoteHits: [],
  };
}

describe('verdictsFromPlan', () => {
  const run = plan([
    ['@product/tools-harness#ci:audit', true],
    ['@apps/web#tc', true],
    ['@product/ui#tc', false],
    ['@apps/web#lint', true],
  ]);

  test('a gate passes only when every task it names is a cache hit', () => {
    const verdicts = verdictsFromPlan(run, [
      '@product/tools-harness#ci:audit',
      'tc',
      'lint',
      '@product/infra-server#lint',
    ]);
    expect(verdicts.get('@product/tools-harness#ci:audit')?.status).toBe(
      'pass'
    );
    expect(verdicts.get('lint')).toEqual({
      status: 'pass',
      detail: 'passed for these inputs (1 task)',
    });
    expect(verdicts.get('tc')).toEqual({
      status: 'fail',
      detail:
        'not run for these inputs — 1 of 2 not passed in the build cache (@product/ui#tc)',
    });
    expect(verdicts.get('@product/infra-server#lint')).toEqual({
      status: 'fail',
      detail: 'not run — bun verify does not plan it',
    });
  });
});
