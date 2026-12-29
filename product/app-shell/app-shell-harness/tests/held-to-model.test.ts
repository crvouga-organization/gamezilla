import { expect, test } from 'bun:test';
import { actionUsage } from '@product/infra-cost-shared/infra-cost-actions';
import type { Costs } from './action-meter';
import { againstThePlan } from './held-to-model';

function planned(changes: Partial<Costs> = {}): Costs {
  const { requests, statements, looks, sentBytes } = actionUsage(
    'onlineMatch',
    'now'
  );
  return {
    requests,
    statements,
    looks,
    sentBytes,
    onlineReports: 0,
    ...changes,
  };
}

test('an action that costs what the model plans is accepted', () => {
  expect(againstThePlan('onlineMatch', planned())).toEqual([]);
});

test('each part that grows beyond the plan is named', () => {
  const { requests, statements, looks, sentBytes } = planned();
  const grown: readonly [Partial<Costs>, string][] = [
    [{ requests: requests + 2 }, 'requests'],
    [{ statements: statements * 1.1 + 1 }, 'database statements'],
    [{ looks: looks + 6 }, 'position reads'],
    [{ sentBytes: sentBytes * 1.2 }, 'bytes leaving the database'],
    [{ onlineReports: 1 }, 'reports of who is online'],
  ];
  for (const [change, part] of grown) {
    const said = againstThePlan('onlineMatch', planned(change));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`${part}, the cost model plans`);
  }
});

test('an action much cheaper than planned asks for a lower plan', () => {
  const { statements } = planned();
  const said = againstThePlan(
    'onlineMatch',
    planned({ statements: statements / 2 })
  );
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('in the cost model');
});
