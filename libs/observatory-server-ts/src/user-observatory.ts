import type {
  LiveFrame,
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
    const { changed, watched } = await withConflictRetry(() =>
      new LiveSessions(this.db, this.ports).heartbeat(device, value)
    );
    if (changed) await this.ports.presenceChanged();
    if (!watched) return { watched: false };
    const users = await this.ports.population.syntheticUsersOf(this.db, [
      device.accountId,
    ]);
    return { watched: users.has(device.accountId) };
  }

  async end(device: LiveDevice): Promise<void> {
    const ended = await this.db.transaction((tx) =>
      new LiveSessions(tx, this.ports).end(device)
    );
    if (ended) await this.ports.presenceChanged();
  }

  async frame(device: LiveDevice, value: LiveFrame): Promise<boolean> {
    const sessionId = await this.db.transaction(async (tx) => {
      const users = await this.ports.population.syntheticUsersOf(tx, [
        device.accountId,
      ]);
      if (!users.has(device.accountId)) return null;
      return new LiveSessions(tx, this.ports).frame(device, value);
    });
    if (sessionId !== null) await this.ports.frameChanged();
    return sessionId !== null;
  }
}
