import type {
  LiveHeartbeat,
  LiveHeartbeatAnswer,
} from '@libs/observatory-shared-ts/live-session';
import { withConflictRetry } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { type LiveDevice, LiveSessions } from './live-sessions';
import type { ObservatoryPorts } from './ports';

export class UserObservatory {
  constructor(
    private readonly db: SqlClient,
    private readonly ports: ObservatoryPorts
  ) {}

  async heartbeat(
    device: LiveDevice,
    value: LiveHeartbeat
  ): Promise<LiveHeartbeatAnswer> {
    const changed = await withConflictRetry(() =>
      new LiveSessions(this.db, this.ports).heartbeat(device, value)
    );
    if (changed) await this.ports.presenceChanged();
    return { watched: false };
  }

  async end(device: LiveDevice): Promise<void> {
    const ended = await this.db.transaction((tx) =>
      new LiveSessions(tx, this.ports).end(device)
    );
    if (ended) await this.ports.presenceChanged();
  }
}
