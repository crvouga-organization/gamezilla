import type { Clock } from '@pkgs/clock-shared-ts/types';
import { getHarnessSqlEngines } from './sql-engines';
import type { HarnessSql } from './sql-types';

export function openFreshHarnessClientSql(
  logicalName: string,
  clock: Clock,
  seed?: number | bigint
): Promise<HarnessSql> {
  return new Promise<HarnessSql>((resolve) => {
    resolve(
      getHarnessSqlEngines().openClient({
        logicalName,
        clock,
        ...(seed === undefined ? {} : { seed }),
      })
    );
  });
}

export function openFreshHarnessServerSql(
  logicalName: string,
  clock: Clock,
  seed?: number | bigint
): Promise<HarnessSql> {
  return new Promise<HarnessSql>((resolve) => {
    resolve(
      getHarnessSqlEngines().openServer({
        logicalName,
        clock,
        ...(seed === undefined ? {} : { seed }),
      })
    );
  });
}

export function openHarnessServerSqlFromSeedBytes(
  logicalName: string,
  clock: Clock,
  seedBytes: Uint8Array
): Promise<HarnessSql> {
  return new Promise<HarnessSql>((resolve) => {
    resolve(
      getHarnessSqlEngines().openServer({
        logicalName,
        clock,
        seedBytes,
      })
    );
  });
}
