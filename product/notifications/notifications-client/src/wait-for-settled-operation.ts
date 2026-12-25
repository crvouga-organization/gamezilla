import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { OperationOutcome } from '@platform/sync-engine-results-shared/operation-outcome';
import type { OperationWatch } from '@platform/sync-engine-snapshots-client/operation-observer';

const NOTIFICATION_ACTION_WAIT_MS = 30_000;

class OperationDidNotSettle extends Error {
  constructor() {
    super('The notification action did not settle in time.');
    this.name = 'OperationDidNotSettle';
    assert.nonEmptyString(
      this.message,
      'OperationDidNotSettle must carry a diagnostic message'
    );
  }
}

function isSettled(outcome: OperationOutcome<unknown>): boolean {
  return (
    outcome.phase !== 'queued' &&
    outcome.phase !== 'accepted' &&
    outcome.phase !== 'retrying'
  );
}

export function waitForSettledOperation<R>(
  watch: OperationWatch<R>,
  timers: Timers,
  waitMs: number = NOTIFICATION_ACTION_WAIT_MS
): Promise<OperationOutcome<R>> {
  return new Promise((resolve, reject) => {
    let stop: () => void = () => undefined;
    const timer = timers.setTimeout(() => {
      stop();
      reject(new OperationDidNotSettle());
    }, waitMs);
    const check = (): void => {
      const outcome = watch.getSnapshot();
      if (outcome === null || outcome === undefined || !isSettled(outcome))
        return;
      timers.clearTimeout(timer);
      stop();
      resolve(outcome);
    };
    stop = watch.subscribe(check);
    check();
  });
}
