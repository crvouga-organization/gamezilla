import { expect } from 'bun:test';
import {
  type ActionId,
  actionUsage,
} from '@product/infra-cost-shared/infra-cost-actions';
import { STATEMENTS_PER_ONLINE_REPORT } from '@product/infra-cost-shared/infra-cost-forecast';
import type { Costs } from './action-meter';

const BYTES_PER_ONLINE_REPORT = 400;
const OUTDATED_BELOW = 0.75;

type Part = {
  readonly name: string;
  readonly spent: number;
  readonly planned: number;
  readonly atMost: number;
};

export type Doing = {
  readonly people?: number;
  readonly onlineReports?: number;
};

function partsOf(
  id: ActionId,
  costs: Costs,
  { people = 1, onlineReports = 0 }: Doing
): readonly Part[] {
  const plan = actionUsage(id, 'now');
  const requests = plan.requests * people;
  const statements =
    plan.statements * people +
    costs.onlineReports * STATEMENTS_PER_ONLINE_REPORT;
  const looks = plan.looks * people;
  return [
    {
      name: 'requests',
      spent: costs.requests,
      planned: requests,
      atMost: requests + 1,
    },
    {
      name: 'database statements',
      spent: costs.statements,
      planned: statements,
      atMost: 1.05 * statements + 1,
    },
    {
      name: 'position reads',
      spent: costs.looks,
      planned: looks,
      atMost: looks + 5,
    },
    {
      name: 'reports of who is online',
      spent: costs.onlineReports,
      planned: onlineReports,
      atMost: onlineReports,
    },
  ];
}

function bytesOf(
  id: ActionId,
  costs: Costs,
  { people = 1 }: Doing
): readonly Part[] {
  const planned =
    actionUsage(id, 'now').sentBytes * people +
    costs.onlineReports * BYTES_PER_ONLINE_REPORT;
  return [
    {
      name: 'bytes leaving the database',
      spent: costs.sentBytes,
      planned,
      atMost: 1.1 * planned + 300,
    },
  ];
}

export function againstThePlan(
  id: ActionId,
  costs: Costs,
  doing: Doing = {}
): readonly string[] {
  const counted = partsOf(id, costs, doing);
  const over = [...counted, ...bytesOf(id, costs, doing)].filter(
    ({ spent, atMost }) => spent > atMost
  );
  const under = counted.filter(
    ({ spent, planned }) => spent + 2 < planned * OUTDATED_BELOW
  );
  return [
    ...over.map(
      ({ name, spent, planned }) =>
        `${id} takes ${String(spent)} ${name}, the cost model plans ${String(planned)}`
    ),
    ...under.map(
      ({ name, spent, planned }) =>
        `${id} takes only ${String(spent)} ${name}, lower the ${String(planned)} in the cost model`
    ),
  ];
}

export function expectPlanned(id: ActionId, costs: Costs, doing?: Doing): void {
  expect(againstThePlan(id, costs, doing)).toEqual([]);
}
