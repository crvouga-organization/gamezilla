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
      value.game === null
        ? sql`population_live_sessions.game IS NULL`
        : sql`population_live_sessions.game = excluded.game`;
    const written = await this.tx.run(sql`
      INSERT INTO population_live_sessions (
        id, created_at, updated_at, account_id, device_id, place, activity, game, heartbeat_at
      )
      SELECT
        ${this.ports.createId()}, ${now}, ${now},
        ${device.accountId}, ${device.deviceId},
        ${value.place}, ${value.activity}, ${value.game}, ${now}
      WHERE EXISTS (
        SELECT 1 FROM population_live_sessions
        WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId}
          AND deleted_at IS NULL AND heartbeat_at > ${cutoff}
      ) OR NOT EXISTS (
        SELECT 1 FROM population_live_sessions
        WHERE deleted_at IS NULL AND heartbeat_at > ${cutoff}
        LIMIT 1 OFFSET ${LIVE_SESSIONS_KEPT - 1}
      )
      ON CONFLICT (account_id, device_id) DO UPDATE SET
        place = excluded.place,
        activity = excluded.activity,
        game = excluded.game,
        heartbeat_at = excluded.heartbeat_at,
        updated_at = excluded.updated_at,
        deleted_at = NULL
      WHERE NOT (
        population_live_sessions.deleted_at IS NULL
        AND population_live_sessions.heartbeat_at > ${freshAfter}
        AND population_live_sessions.heartbeat_at <= ${now}
        AND population_live_sessions.place = excluded.place
        AND population_live_sessions.activity = excluded.activity
        AND ${sameGame}
      )`);
    if (written.changes === 1) return 'kept';
    const [existing] = await this.tx.query(sql<{ readonly ok: number }>`
      SELECT 1 AS ok FROM population_live_sessions
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId}
        AND deleted_at IS NULL AND heartbeat_at > ${cutoff}
      LIMIT 1`);
    return existing !== undefined ? 'kept' : 'full';
  }

  async end(device: LiveDevice): Promise<void> {
    const now = this.now();
    await this.tx.run(sql`
      UPDATE population_live_sessions SET deleted_at = ${now}, updated_at = ${now}, frame = NULL
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId} AND deleted_at IS NULL`);
  }
}
