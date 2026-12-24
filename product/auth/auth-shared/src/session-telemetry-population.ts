import { isSyntheticPopulationAddress } from '@product/synthetic-population-shared/telemetry-population';
import type { VerifiedSession } from '@platform/sign-in-shared/verified-session';
import type { SqlTx } from '@platform/sql-client-shared/interface';

export async function sessionTelemetryPopulation(
  tx: SqlTx,
  session: VerifiedSession
): Promise<boolean | undefined> {
  if (session.synthetic === true) return true;
  if (await isSyntheticPopulationAddress(tx, session.email)) return true;
  return session.synthetic;
}
