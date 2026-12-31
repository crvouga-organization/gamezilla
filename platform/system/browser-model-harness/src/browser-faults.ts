import {
  createFaultRecorder,
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';

function workerFailure(recorder: FaultRecorder, action: string) {
  const slot = createFaultSlot<true>(recorder);
  return {
    arm: (thenMs: number) => slot.expect(true, { action, args: [thenMs] }),
    pending: () => slot.pending() !== null,
    calm: slot.calm,
    fails() {
      const firstLoad = recorder.count(action) === 1;
      const failure = slot.take();
      if (failure !== null) failure.fire();
      else if (firstLoad) recorder.visit(action, [0], false);
      return failure !== null;
    },
  };
}

type BrowserTroubles = {
  readonly recorder: FaultRecorder;
  readonly databaseLoad: ReturnType<typeof workerFailure>;
  readonly sharedLoad: ReturnType<typeof workerFailure>;
  linger: readonly [number, number] | null;
  busyPeriods: number;
  areasAreRefused: boolean;
  endedSharedWorkers: number;
  areOver: boolean;
};

export function createBrowserFaults(): BrowserTroubles {
  const recorder = createFaultRecorder();
  return {
    recorder,
    databaseLoad: workerFailure(recorder, 'databaseWorkerFailsToLoad'),
    sharedLoad: workerFailure(recorder, 'sharedWorkerFailsToLoad'),
    linger: null,
    busyPeriods: 0,
    areasAreRefused: false,
    endedSharedWorkers: 0,
    areOver: false,
  };
}

export function createQuota(
  action: 'storageIsFull' | 'areaIsFull',
  used: () => number,
  normal: number,
  recorder?: FaultRecorder
) {
  let limit = normal;
  let args: readonly number[] | null = null;
  return {
    limitTo(spare: number | null, thenMs = 0) {
      recorder?.count(action);
      limit = spare === null ? normal : used() + spare;
      args = spare === null ? null : [thenMs, spare];
    },
    isLimited: () => limit !== normal,
    refuses(growth: number) {
      if (growth <= 0) return false;
      const refused = used() + growth > limit;
      if (refused && args !== null) recorder?.visit(action, args, true);
      if (!refused && recorder?.count(action) === 1)
        recorder.visit(action, [0, 0], false);
      return refused;
    },
  };
}
