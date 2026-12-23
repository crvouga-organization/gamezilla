// @io-wall-ok coordination
import {
  executeFixture,
  fixtureCommand,
} from '@pkgs/sql-client-root-harness-ts/web-fixture';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

type Device = {
  evaluate<T>(fn: () => Promise<T>): Promise<T>;
  evaluate(
    fn: typeof executeFixture,
    command: ReturnType<typeof fixtureCommand>
  ): Promise<void>;
};

export async function localDeviceDatabase(page: Device, origin: string) {
  const names = await page.evaluate(
    async () =>
      (await navigator.locks.query()).held
        ?.map((lock) => lock.name ?? '')
        .filter((name) => name.startsWith('sync-owner:user_')) ?? []
  );
  const dbName = names[0]?.slice('sync-owner:'.length);
  if (names.length !== 1 || !dbName)
    throw Error(
      'Expected one active device database, found ' + String(names.length)
    );
  return {
    run: (statement: Sql<unknown>) =>
      page.evaluate(executeFixture, fixtureCommand(statement, dbName, origin)),
  };
}
