import type { LiveHeartbeat } from '@libs/observatory-shared-ts/live-session';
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

  async heartbeat(device: LiveDevice, value: LiveHeartbeat): Promise<boolean> {
    const nowMs = this.ports.clock.now();
    const now = isoAt(nowMs);
    const before = await this.tx.query(sql<PreviousLiveSession>`
      SELECT place, activity, game, heartbeat_at, deleted_at
      FROM population_live_sessions
      WHERE account_id = ${device.accountId} AND device_id = ${device.deviceId}`);
    const status = classifyHeartbeat(before[0], value, nowMs);
    if (!status.skipWrite) {
      await this.tx.run(sql`
        INSERT INTO population_live_sessions (id, created_at, updated_at, account_id, device_id, place, activity, game, heartbeat_at)
        VALUES (${this.ports.createId()}, ${now}, ${now}, ${device.accountId}, ${device.deviceId}, ${value.place}, ${value.activity}, ${value.game}, ${now})
        ON CONFLICT (account_id, device_id) DO UPDATE SET place = excluded.place, activity = excluded.activity,
          game = excluded.game, heartbeat_at = excluded.heartbeat_at, updated_at = excluded.updated_at, deleted_at = NULL`);
    }
    return status.changed;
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
    return ended.length > 0;
  }
}
