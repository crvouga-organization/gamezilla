import { withConflictRetry } from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type {
  LiveHeartbeat,
  LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';
import { decideGrantsOnServer } from '@product/permissions-server/decide-on-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { readLiveSession } from './live-session-reads';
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
    const outcome = await withConflictRetry(() =>
      new LiveSessions(this.db, this.ports).heartbeat(device, value)
    );
    if (outcome === 'full') return { watched: false, full: true };
    if (outcome === 'changed') await this.ports.presenceChanged();
    return { watched: false };
  }

  async watch(watcher: LiveDevice, sessionId: string): Promise<boolean> {
    const nowMs = this.ports.clock.now();
    const grants = await decideGrantsOnServer(this.db, {
      actor: watcher,
      keys: [PERMISSION.observatoryWatch],
      nowMs,
    });
    if (!grants.includes(PERMISSION.observatoryWatch)) return false;
    const session = await readLiveSession(this.db, sessionId, nowMs);
    if (session !== null) await this.ports.askForPlace(session.account_id);
    return true;
  }

  async end(device: LiveDevice): Promise<void> {
    const ended = await this.db.transaction((tx) =>
      new LiveSessions(tx, this.ports).end(device)
    );
    if (ended) await this.ports.presenceChanged();
  }
}
