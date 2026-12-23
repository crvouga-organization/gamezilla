import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type {
  PreparedStatement,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { createTransactionChain } from '@pkgs/sql-client-sqlite-root-shared-ts/transaction-chain';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

type Device = {
  delayMs: number;
  underWay: number;
  readonly waiting: Map<unknown, () => void>;
};

export type HarnessDeviceDataDelays = {
  readonly set: (clientId: string, delayMs: number) => void;
  readonly suspend: (clientId: string) => () => void;
  readonly stop: () => void;
  readonly clientOf: (clientId: string, database: SqlClient) => SqlClient;
};

function roundTrip(
  { delayMs, waiting }: Device,
  timers: Timers
): Promise<void> {
  if (delayMs === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = timers.setTimeout(() => {
      waiting.delete(timer);
      resolve();
    }, delayMs);
    waiting.set(timer, resolve);
  });
}

function slowClient(
  device: Device,
  timers: Timers,
  database: SqlClient
): SqlClient {
  const inTurn = createTransactionChain();
  const ask = <T>(call: () => Promise<T>): Promise<T> => {
    if (device.delayMs === 0 && device.underWay === 0) return call();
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
  const deviceOf = (clientId: string): Device => {
    const known = devices.get(clientId);
    if (known !== undefined) return known;
    const device: Device = { delayMs: 0, underWay: 0, waiting: new Map() };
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
