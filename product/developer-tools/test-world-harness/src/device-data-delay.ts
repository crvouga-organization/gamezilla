import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type {
  PreparedStatement,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { createTransactionChain } from '@platform/sql-client-sqlite-shared/transaction-chain';
import type { Sql } from '@platform/sql-shared/sql';

type Device = {
  delayMs: number;
  underWay: number;
  readonly waiting: Map<unknown, () => void>;
  readonly observe: (delayMs: number) => void;
};

type RoundTrip = (clientId: string, delayMs: number) => void;

export type HarnessDeviceDataDelays = {
  readonly onRoundTrip: (listener: RoundTrip) => () => void;
  readonly set: (clientId: string, delayMs: number) => void;
  readonly suspend: (clientId: string) => () => void;
  readonly stop: () => void;
  readonly clientOf: (clientId: string, database: SqlClient) => SqlClient;
};

function roundTrip(
  { delayMs, waiting, observe }: Device,
  timers: Timers
): Promise<void> {
  if (delayMs === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = timers.setTimeout(() => {
      waiting.delete(timer);
      resolve();
    }, delayMs);
    waiting.set(timer, resolve);
    observe(delayMs);
  });
}

function slowClient(
  device: Device,
  timers: Timers,
  database: SqlClient
): SqlClient {
  const inTurn = createTransactionChain();
  const ask = <T>(call: () => Promise<T>): Promise<T> => {
    if (device.delayMs === 0 && device.underWay === 0) {
      device.observe(0);
      return call();
    }
    device.underWay += 1;
    return inTurn(async () => {
      try {
        return await call();
      } finally {
        await roundTrip(device, timers);
        device.underWay -= 1;
      }
    });
  };
  return {
    connect: () => database.connect(),
    disconnect: () => database.disconnect(),
    query: (query) => ask(() => database.query(query)),
    run: (query) => ask(() => database.run(query)),
    prepare: <T extends Record<string, unknown>>(
      query: Sql<T>
    ): PreparedStatement<T> => {
      const statement = database.prepare(query);
      return {
        query: (params) => ask(() => statement.query(params)),
        run: (params) => ask(() => statement.run(params)),
      };
    },
    transaction: (body, mode) => ask(() => database.transaction(body, mode)),
  };
}

export function createHarnessDeviceDataDelays(
  timers: Timers
): HarnessDeviceDataDelays {
  const devices = new Map<string, Device>();
  const listeners = new Set<RoundTrip>();
  const deviceOf = (clientId: string): Device => {
    const known = devices.get(clientId);
    if (known !== undefined) return known;
    const device: Device = {
      delayMs: 0,
      underWay: 0,
      waiting: new Map(),
      observe: (delayMs) => {
        for (const listener of listeners) listener(clientId, delayMs);
      },
    };
    devices.set(clientId, device);
    return device;
  };
  const set = (clientId: string, delayMs: number): void => {
    assert.ok(
      Number.isFinite(delayMs) && delayMs >= 0,
      'a round trip takes a finite time',
      { clientId, delayMs }
    );
    const device = deviceOf(clientId);
    device.delayMs = delayMs;
    if (delayMs > 0) return;
    for (const [timer, answer] of device.waiting) {
      timers.clearTimeout(timer);
      answer();
    }
    device.waiting.clear();
  };
  return {
    onRoundTrip(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set,
    suspend: (clientId) => {
      const { delayMs } = deviceOf(clientId);
      set(clientId, 0);
      return () => set(clientId, delayMs);
    },
    stop: () => {
      for (const clientId of devices.keys()) set(clientId, 0);
    },
    clientOf: (clientId, database) =>
      slowClient(deviceOf(clientId), timers, database),
  };
}
