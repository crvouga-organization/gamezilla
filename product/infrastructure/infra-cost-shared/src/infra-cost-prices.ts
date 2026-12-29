import { assert } from '@platform/assert-shared/singleton';
import {
  ACTION_IDS,
  type ActionId,
  type ActionUsage,
  actionUsage,
  MEASURED_ACTIONS,
  type MeasuredSide,
} from './infra-cost-actions';
import {
  type AssumptionValues,
  scenarioValues,
} from './infra-cost-assumptions';
import {
  type MonthlyUsage,
  meteredUsd,
  NO_USAGE,
  OBJECT_MEMORY_GB,
} from './infra-cost-model';

const BYTES_PER_GB = 1_000_000_000;
const MESSAGES_PER_BILLED_CALL = 20;
const MONTHS_KEPT = 12;
const DAYS_PER_MONTH = 30;
const WIRE_BYTES_PER_STATEMENT = 100;
const TIMES_PRICED = 1_000_000;

function storedForAYearGb(each: ActionUsage, diskPerValueByte: number): number {
  const byteMonths =
    each.keptForGoodBytes * MONTHS_KEPT +
    (each.keptSevenDaysBytes * 7) / DAYS_PER_MONTH +
    each.keptThirtyDaysBytes +
    (each.keptHundredDaysBytes * 100) / DAYS_PER_MONTH;
  return (byteMonths * diskPerValueByte) / BYTES_PER_GB;
}

function metered(each: ActionUsage, values: AssumptionValues): MonthlyUsage {
  const requests = each.requests + each.roomConnections;
  const calls = each.roomConnections + each.roomCalls + each.notices;
  const messages = each.roomMessages + each.looks;
  const awakeMs =
    calls * values.objectMsPerCall + messages * values.objectMsPerMessage;
  return {
    ...NO_USAGE,
    workerRequests: requests,
    workerCpuMs: requests * values.cpuMsPerRequest,
    objectRequests: calls + messages / MESSAGES_PER_BILLED_CALL,
    objectGbSeconds: (awakeMs / 1_000) * OBJECT_MEMORY_GB,
    objectRowsWritten: each.roomRows,
    databaseSentGb:
      (each.sentBytes + each.statements * WIRE_BYTES_PER_STATEMENT) /
      BYTES_PER_GB,
    databaseStoredGb: storedForAYearGb(each, values.diskPerValueByte),
  };
}

export function pricePerMillionUsd(id: ActionId, side: MeasuredSide): number {
  const values = scenarioValues('expected');
  const price =
    meteredUsd(metered(actionUsage(id, side), values)) * TIMES_PRICED;
  assert.ok(Number.isFinite(price), 'an action has a price');
  return price;
}

export type ActionPrice = {
  readonly id: ActionId;
  readonly name: string;
  readonly beforeUsd: number;
  readonly nowUsd: number;
};

export function actionPrices(): readonly ActionPrice[] {
  return ACTION_IDS.map((id) => ({
    id,
    name: MEASURED_ACTIONS[id].name,
    beforeUsd: pricePerMillionUsd(id, 'before'),
    nowUsd: pricePerMillionUsd(id, 'now'),
  }));
}
