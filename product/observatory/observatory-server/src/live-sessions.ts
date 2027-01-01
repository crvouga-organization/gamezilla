import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { LIVE_HEARTBEAT_MS } from '@product/observatory-shared/live-reporting';
import {
  LIVE_SESSIONS_KEPT,
  type LiveHeartbeat,
} from '@product/observatory-shared/live-session';
import { onlineCutoff } from './live-session-reads';
import { isoAt, type ObservatoryPorts } from './ports';

const HEARTBEAT_WRITE_THROTTLE_MS = LIVE_HEARTBEAT_MS / 2;

export type LiveDevice = {
  readonly accountId: string;
  readonly deviceId: string;
};

export type HeartbeatOutcome = 'kept' | 'full';

export class LiveSessions {
  constructor(
    private readonly tx: SqlTx,
    private readonly ports: Pick<ObservatoryPorts, 'clock' | 'createId'>
  ) {}

  private now(): string {
    return isoAt(this.ports.clock.now());
  }

  async heartbeat(
    device: LiveDevice,
    value: LiveHeartbeat
  ): Promise<HeartbeatOutcome> {
    const nowMs = this.ports.clock.now();
    const now = isoAt(nowMs);
    const cutoff = onlineCutoff(nowMs);
    const freshAfter = isoAt(nowMs - HEARTBEAT_WRITE_THROTTLE_MS);
    const sameGame =
      value.game === null ? sql`game IS NULL` : sql`game = ${value.game}`;
    const [decision] = await this.tx.query(sql<{
      action: 'skip' | 'write' | 'full';
    }>`
      SELECT COALESCE((
        SELECT CASE WHEN heartbeat_at > ${freshAfter} AND heartbeat_at <= ${now}
          AND place = ${value.place} AND activity = ${value.activity}
          AND ${sameGame}
          THEN 'skip' ELSE 'write' END
        FROM population_live_sessions
        WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId}
          AND deleted_at IS NULL AND heartbeat_at > ${cutoff}
      ), CASE WHEN EXISTS (
        SELECT 1 FROM population_live_sessions
        WHERE deleted_at IS NULL AND heartbeat_at > ${cutoff}
        LIMIT 1 OFFSET ${LIVE_SESSIONS_KEPT - 1}
      ) THEN 'full' ELSE 'write' END) AS action`);
    if (decision === undefined) throw new Error('Missing heartbeat decision');
    if (decision.action === 'full') return 'full';
    if (decision.action === 'write') {
      await this.tx.run(sql`
        INSERT INTO population_live_sessions (id, created_at, updated_at, account_id, device_id, place, activity, game, heartbeat_at)
        VALUES (${this.ports.createId()}, ${now}, ${now}, ${device.accountId}, ${device.deviceId}, ${value.place}, ${value.activity}, ${value.game}, ${now})
        ON CONFLICT (account_id, device_id) DO UPDATE SET place = excluded.place, activity = excluded.activity,
          game = excluded.game, heartbeat_at = excluded.heartbeat_at, updated_at = excluded.updated_at, deleted_at = NULL`);
    }
    return 'kept';
  }

  async end(device: LiveDevice): Promise<void> {
    const now = this.now();
    await this.tx.run(sql`
      UPDATE population_live_sessions SET deleted_at = ${now}, updated_at = ${now}, frame = NULL
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId} AND deleted_at IS NULL`);
  }
}
