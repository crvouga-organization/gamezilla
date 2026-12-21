import {
  LIVE_WATCH_LEASE_MS,
  type LiveFrame,
  type LiveHeartbeat,
} from '@libs/observatory-shared-ts/live-session';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { onlineCutoff } from './live-session-reads';
import { isoAt, type ObservatoryPorts } from './ports';

const HEARTBEAT_WRITE_THROTTLE_MS = 10_000;

type PreviousLiveSession = {
  readonly place: string | null;
  readonly activity: string | null;
  readonly game: string | null;
  readonly heartbeat_at: string | null;
  readonly deleted_at: string | null;
  readonly watch_id: string | null;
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
  readonly changed: boolean;
  readonly skipWrite: boolean;
  readonly watched: boolean;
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
    changed,
    skipWrite: !changed && isFreshBeat(lastBeat, nowMs),
    watched: (previous?.watch_id ?? null) !== null,
  };
}

export type LiveDevice = {
  readonly accountId: string;
  readonly deviceId: string;
};

export class LiveSessions {
  constructor(
    private readonly tx: SqlTx,
    private readonly ports: Pick<ObservatoryPorts, 'clock' | 'createId'>
  ) {}

  private now(): string {
    return isoAt(this.ports.clock.now());
  }

  private cutoff(): string {
    return onlineCutoff(this.ports.clock.now());
  }

  async heartbeat(
    device: LiveDevice,
    value: LiveHeartbeat
  ): Promise<{ changed: boolean; watched: boolean }> {
    const nowMs = this.ports.clock.now();
    const now = isoAt(nowMs);
    const before =
      await this.tx.query(sql<PreviousLiveSession>`SELECT s.place, s.activity, s.game, s.heartbeat_at, s.deleted_at, w.id AS watch_id
      FROM (SELECT 1 AS one) AS device
      LEFT JOIN population_live_sessions s
        ON s.account_id = ${device.accountId} AND s.device_id = ${device.deviceId}
      LEFT JOIN population_live_watches w
        ON w.account_id = ${device.accountId} AND w.device_id = ${device.deviceId}
        AND w.deleted_at IS NULL AND w.watched_until > ${now}`);
    const status = classifyHeartbeat(before[0], value, nowMs);
    if (!status.skipWrite) {
      await this.tx.run(sql`
        INSERT INTO population_live_sessions (id, created_at, updated_at, account_id, device_id, place, activity, game, heartbeat_at)
        VALUES (${this.ports.createId()}, ${now}, ${now}, ${device.accountId}, ${device.deviceId}, ${value.place}, ${value.activity}, ${value.game}, ${now})
        ON CONFLICT (account_id, device_id) DO UPDATE SET place = excluded.place, activity = excluded.activity,
          game = excluded.game, heartbeat_at = excluded.heartbeat_at, updated_at = excluded.updated_at, deleted_at = NULL`);
    }
    return {
      changed: status.changed,
      watched: status.watched,
    };
  }

  async endQuiet(): Promise<boolean> {
    const now = this.now();
    const ended = await this.tx.query(sql<{ id: string }>`
      UPDATE population_live_sessions SET deleted_at = ${now}, updated_at = ${now}, frame = NULL
      WHERE deleted_at IS NULL AND heartbeat_at <= ${this.cutoff()} RETURNING id`);
    return ended.length > 0;
  }

  async end(device: LiveDevice): Promise<boolean> {
    const now = this.now();
    const ended = await this.tx.query(sql<{ id: string }>`
      UPDATE population_live_sessions SET deleted_at = ${now}, updated_at = ${now}, frame = NULL
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId} AND deleted_at IS NULL RETURNING id`);
    await this.tx.run(sql`
      UPDATE population_live_watches SET deleted_at = ${now}, updated_at = ${now}
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId} AND deleted_at IS NULL`);
    return ended.length > 0;
  }

  async watched(device: LiveDevice): Promise<boolean> {
    const rows = await this.tx.query(sql<{ id: string }>`
      SELECT id FROM population_live_watches
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId}
        AND deleted_at IS NULL AND watched_until > ${this.now()}`);
    return rows.length > 0;
  }

  async frame(device: LiveDevice, value: LiveFrame): Promise<string | null> {
    if (!(await this.watched(device))) return null;
    const now = this.now();
    const rows = await this.tx.query(sql<{ id: string }>`
      UPDATE population_live_sessions SET frame = ${value.html}, frame_at = ${now}, updated_at = ${now}
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId} AND deleted_at IS NULL
      RETURNING id`);
    return rows[0]?.id ?? null;
  }

  async watch(device: LiveDevice): Promise<boolean> {
    const started = !(await this.watched(device));
    const now = this.now();
    const until = isoAt(this.ports.clock.now() + LIVE_WATCH_LEASE_MS);
    await this.tx.run(sql`
      INSERT INTO population_live_watches (id, created_at, updated_at, account_id, device_id, watched_until)
      VALUES (${this.ports.createId()}, ${now}, ${now}, ${device.accountId}, ${device.deviceId}, ${until})
      ON CONFLICT (account_id, device_id) DO UPDATE SET watched_until = excluded.watched_until,
        updated_at = excluded.updated_at, deleted_at = NULL`);
    return started;
  }
}
