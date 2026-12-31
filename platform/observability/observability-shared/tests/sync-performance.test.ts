import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import {
  installSyncPerformance,
  type MeasurementTimers,
} from '@platform/observability-shared/metric-contract';
import {
  observeSync,
  observeSyncNow,
} from '@platform/observability-shared/span';

afterEach(() => metrics.disable());

type Point = {
  readonly name: string;
  readonly value: number;
  readonly attributes: MetricAttributes;
};

function measurements(): Point[] {
  const points: Point[] = [];
  const instrument = (name: string) => ({
    add: (value: number, attributes: MetricAttributes = {}) => {
      points.push({ name, value, attributes });
    },
    record: (value: number, attributes: MetricAttributes = {}) => {
      points.push({ name, value, attributes });
    },
  });
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: instrument,
    createHistogram: instrument,
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return points;
}

test('unsampled work counts exact threshold boundaries and failures separately', async () => {
  const points = measurements();
  let now = 0;
  const uninstall = installSyncPerformance(() => now);
  try {
    expect(
      observeSyncNow('database', () => {
        now += 15;
        return 'connected';
      })
    ).toBe('connected');
    await expect(
      observeSync('database', () => {
        now += 1;
        throw new Error('unavailable');
      })
    ).rejects.toThrow('unavailable');
    expect(points.map((p) => p.name)).toEqual(
      Array(4).fill('sync.work.target')
    );
    expect(
      points
        .filter((p) => p.name === 'sync.work.target')
        .map((p) => p.attributes['app.outcome'])
    ).toEqual(['good', 'good', 'bad', 'bad']);
  } finally {
    uninstall();
  }
});

test('missing and reversed clocks cannot report successful latency', () => {
  const points = measurements();
  observeSyncNow('hash', () => 'hash');
  expect(points).toHaveLength(0);
  let now = 10;
  const uninstall = installSyncPerformance(() => now);
  try {
    observeSyncNow('database', () => {
      now = 0;
    });
    expect(
      points
        .filter((p) => p.name === 'sync.work.target')
        .map((p) => p.attributes['app.outcome'])
    ).toEqual(['unknown', 'unknown']);
  } finally {
    uninstall();
  }
});

function databaseTailOutcomes(points: readonly Point[]): string[] {
  return points
    .filter((point) => point.attributes['app.sync.target'] === 'database-tail')
    .map((point) => String(point.attributes['app.outcome']));
}

function manualTimers(): {
  readonly fire: () => void;
  readonly timers: MeasurementTimers;
} {
  let timeout: (() => void) | undefined;
  return {
    fire: () => timeout?.(),
    timers: {
      setTimeout: (run) => {
        timeout = run;
        return 1;
      },
      clearTimeout: () => {
        timeout = undefined;
      },
    },
  };
}

test('an early deadline timer does not fail a database read that then finishes inside 50 ms', async () => {
  const points = measurements();
  let now = 0;
  const timers = manualTimers();
  const uninstall = installSyncPerformance(() => now, {
    cohort: () => 'server',
    timers: timers.timers,
  });
  try {
    let release: (value: string) => void = () => {};
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const operation = observeSync('database', () => pending);
    timers.fire();
    expect(points).toHaveLength(0);
    now = 10;
    release('ok');
    await operation;
    expect(databaseTailOutcomes(points)).toEqual(['good']);
  } finally {
    uninstall();
  }
});

test('an early deadline timer still counts a database read that finishes after 50 ms', async () => {
  const points = measurements();
  let now = 0;
  const timers = manualTimers();
  const uninstall = installSyncPerformance(() => now, {
    cohort: () => 'server',
    timers: timers.timers,
  });
  try {
    let release: (value: string) => void = () => {};
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const operation = observeSync('database', () => pending);
    timers.fire();
    expect(points).toHaveLength(0);
    now = 60;
    release('late');
    await operation;
    expect(databaseTailOutcomes(points)).toEqual(['bad']);
  } finally {
    uninstall();
  }
});

test('a deadline timer that runs inside setTimeout does not fail a fast database read', async () => {
  const points = measurements();
  let now = 0;
  const uninstall = installSyncPerformance(() => now, {
    cohort: () => 'server',
    timers: {
      setTimeout: (run) => {
        run();
        return 1;
      },
      clearTimeout: () => undefined,
    },
  });
  try {
    observeSyncNow('database', () => {
      now += 10;
      return 'ok';
    });
    expect(databaseTailOutcomes(points)).toEqual(['good']);
  } finally {
    uninstall();
  }
});

test('an operation that never finishes consumes its budget once at the deadline', async () => {
  const points = measurements();
  let timeout: (() => void) | undefined;
  let now = 0;
  let finish: () => void = () => {};
  const blocked = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const uninstall = installSyncPerformance(() => now, {
    cohort: () => 'foreground',
    timers: {
      setTimeout: (run) => {
        timeout = run;
        return 1;
      },
      clearTimeout: () => {},
    },
  });
  try {
    const operation = observeSync('read', () => blocked);
    now = 2000;
    timeout?.();
    expect(
      points
        .filter((p) => p.name === 'sync.work.target')
        .map((p) => p.attributes['app.outcome'])
    ).toEqual(['bad', 'bad', 'bad']);
    finish();
    await operation;
    expect(points.filter((p) => p.name === 'sync.work.target')).toHaveLength(3);
  } finally {
    uninstall();
  }
});

test('fulfilled operational failures consume the target budget without changing their result', async () => {
  const points = measurements();
  const uninstall = installSyncPerformance(() => 1);
  const failure = { ok: false, code: 'STORAGE_FULL' };
  try {
    expect(
      await observeSync(
        'local-write',
        () => failure,
        undefined,
        (result) => result.ok
      )
    ).toBe(failure);
    expect(
      points
        .filter((point) => point.name === 'sync.work.target')
        .map((point) => point.attributes['app.outcome'])
    ).toEqual(['bad', 'bad']);
  } finally {
    uninstall();
  }
});

test('shutdown releases pending deadline timers and cannot later count success', async () => {
  const points = measurements();
  let cleared = 0;
  let resolve: () => void = () => {};
  const blocked = new Promise<void>((done) => {
    resolve = done;
  });
  const uninstall = installSyncPerformance(() => 0, {
    timers: {
      setTimeout: () => 1,
      clearTimeout: () => {
        cleared += 1;
      },
    },
  });
  const operation = observeSync('read', () => blocked);
  uninstall();
  expect(cleared).toBe(1);
  resolve();
  await operation;
  expect(
    points
      .filter((point) => point.name === 'sync.work.target')
      .map((point) => point.attributes['app.outcome'])
  ).toEqual(['bad', 'bad', 'bad']);
});

test('persisted queue age consumes the deadline budget and invalid clock evidence stays unknown', async () => {
  const { beginSyncMeasurement } = await import(
    '@platform/observability-shared/metric-contract'
  );
  const points = measurements();
  let now = 0;
  const stop = installSyncPerformance(() => now);
  try {
    const finish = beginSyncMeasurement('delivery', 300);
    now = 10;
    finish(true);
    beginSyncMeasurement('delivery', -1)(true);
    expect(
      points
        .filter((p) => p.name === 'sync.work.target')
        .map((p) => p.attributes['app.outcome'])
    ).toEqual(['bad', 'good', 'unknown', 'unknown']);
  } finally {
    stop();
  }
});

test('a captured measurement cannot revive a shut down telemetry root', async () => {
  const { captureSyncMeasurement } = await import(
    '@platform/observability-shared/metric-contract'
  );
  const points = measurements();
  const stop = installSyncPerformance(() => 0);
  const captured = captureSyncMeasurement();
  stop();
  captured('reconnect')(true);
  expect(points).toHaveLength(0);
});

test('a foreground change still counts when the page leaves the foreground before it finishes', async () => {
  const points = measurements();
  let now = 0;
  let visible = true;
  const uninstall = installSyncPerformance(() => now, {
    cohort: () => (visible ? 'foreground' : 'background'),
  });
  try {
    let release: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const operation = observeSync('local-write', () => blocked);
    visible = false;
    now = 10;
    release();
    await operation;
    expect(
      points
        .filter((point) => point.name === 'sync.work.target')
        .map((point) => point.attributes['app.outcome'])
    ).toEqual(['good', 'good']);
  } finally {
    uninstall();
  }
});
