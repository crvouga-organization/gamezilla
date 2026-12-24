import type {
  LiveHeartbeat,
  LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';
import { withConflictRetry } from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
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
