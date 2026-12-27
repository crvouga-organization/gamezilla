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

type PreviousLiveSession = {
  readonly place: string | null;
  readonly activity: string | null;
  readonly game: string | null;
  readonly heartbeat_at: string | null;
  readonly deleted_at: string | null;
};

function isFreshBeat(lastBeat: string | null, nowMs: number): boolean {
  if (lastBeat === null) return false;
  const lastBeatMs = Date.parse(lastBeat);
  return (
    Number.isFinite(lastBeatMs) &&
    nowMs >= lastBeatMs &&
    nowMs - lastBeatMs < HEARTBEAT_WRITE_THROTTLE_MS
  );
}

function classifyHeartbeat(
  previous: PreviousLiveSession | undefined,
  value: LiveHeartbeat,
  nowMs: number
): {
  readonly arrived: boolean;
  readonly changed: boolean;
  readonly skipWrite: boolean;
} {
  const lastBeat = previous?.heartbeat_at ?? null;
  const arrived =
    lastBeat === null ||
    previous?.deleted_at !== null ||
    new Date(lastBeat).toISOString() <= onlineCutoff(nowMs);
  const moved =
    lastBeat !== null &&
    (previous?.place !== value.place ||
      previous.activity !== value.activity ||
      previous.game !== value.game);
  const changed = arrived || moved;
  return {
    arrived,
    changed,
    skipWrite: !changed && isFreshBeat(lastBeat, nowMs),
  };
}

export type LiveDevice = {
  readonly accountId: string;
  readonly deviceId: string;
};

export type HeartbeatOutcome = 'changed' | 'unchanged' | 'full';

export class LiveSessions {
  constructor(
    private readonly tx: SqlTx,
    private readonly ports: Pick<ObservatoryPorts, 'clock' | 'createId'>
  ) {}

  private now(): string {
    return isoAt(this.ports.clock.now());
  }

  private async isFull(nowMs: number): Promise<boolean> {
    const counted = await this.tx.query(sql<{ online: number | string }>`
      SELECT COUNT(*) AS online FROM (
        SELECT account_id FROM population_live_sessions
        WHERE deleted_at IS NULL AND heartbeat_at > ${onlineCutoff(nowMs)}
        LIMIT ${LIVE_SESSIONS_KEPT}
      ) AS recent`);
    return Number(counted[0]?.online ?? 0) >= LIVE_SESSIONS_KEPT;
  }

  async heartbeat(
    device: LiveDevice,
    value: LiveHeartbeat
  ): Promise<HeartbeatOutcome> {
    const nowMs = this.ports.clock.now();
    const now = isoAt(nowMs);
    const before = await this.tx.query(sql<PreviousLiveSession>`
      SELECT place, activity, game, heartbeat_at, deleted_at
      FROM population_live_sessions
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId}`);
    const status = classifyHeartbeat(before[0], value, nowMs);
    if (status.arrived && (await this.isFull(nowMs))) return 'full';
    if (!status.skipWrite) {
      await this.tx.run(sql`
        INSERT INTO population_live_sessions (id, created_at, updated_at, account_id, device_id, place, activity, game, heartbeat_at)
        VALUES (${this.ports.createId()}, ${now}, ${now}, ${device.accountId}, ${device.deviceId}, ${value.place}, ${value.activity}, ${value.game}, ${now})
        ON CONFLICT (account_id, device_id) DO UPDATE SET place = excluded.place, activity = excluded.activity,
          game = excluded.game, heartbeat_at = excluded.heartbeat_at, updated_at = excluded.updated_at, deleted_at = NULL`);
    }
    return status.changed ? 'changed' : 'unchanged';
  }

  async end(device: LiveDevice): Promise<boolean> {
    const now = this.now();
    const ended = await this.tx.query(sql<{ id: string }>`
      UPDATE population_live_sessions SET deleted_at = ${now}, updated_at = ${now}, frame = NULL
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId} AND deleted_at IS NULL RETURNING id`);
    return ended.length > 0;
  }
}
