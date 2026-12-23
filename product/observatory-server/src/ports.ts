import type { Clock } from '@platform/clock-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type SyntheticUserOfAccount = {
  readonly id: string;
  readonly paused: boolean;
};

export type SyntheticPopulationPort = {
  readonly syntheticUsersOf: (
    tx: Pick<SqlTx, 'query'>,
    accountIds: readonly string[]
  ) => Promise<ReadonlyMap<string, SyntheticUserOfAccount>>;
  readonly recordWatchStarted: (
    tx: SqlTx,
    watch: {
      readonly actorId: string;
      readonly sessionId: string;
      readonly watchedAccountId: string;
    }
  ) => Promise<void>;
};

export type SyntheticPopulationPortFactory = (ports: {
  readonly clock: Clock;
  readonly createId: CreateId;
}) => SyntheticPopulationPort;

export type ObservatoryPorts = {
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly population: SyntheticPopulationPort;
  readonly presenceChanged: () => Promise<void>;
  readonly frameChanged: () => Promise<void>;
};

export function isoAt(ms: number): string {
  return new Date(ms).toISOString();
}
