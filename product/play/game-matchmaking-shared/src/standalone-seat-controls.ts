import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import {
  type SeatControlChangedPayload,
  seatControlChangedSchema,
} from './simulation-execution';

type SeatControlRow = {
  owner_id: string | null;
  client_id: string | null;
  token_hash: string | null;
  epoch: number | null;
};

function activeControls(ownerIds: readonly string[]) {
  return sql<SeatControlRow>`
    SELECT chess_multiplayer_device_control.owner_id,
      chess_multiplayer_device_control.client_id,
      chess_multiplayer_device_control.token_hash,
      chess_multiplayer_device_control.epoch
    FROM chess_multiplayer_device_control
    WHERE chess_multiplayer_device_control.owner_id IN (${join([...ownerIds])})
      AND chess_multiplayer_device_control.deleted_at IS NULL
      AND chess_multiplayer_device_control.client_id IS NOT NULL
      AND chess_multiplayer_device_control.token_hash IS NOT NULL
      AND chess_multiplayer_device_control.epoch > 0`;
}

async function querySeatControls(
  tx: SqlTx,
  ownerIds: readonly string[]
): Promise<SeatControlChangedPayload[]> {
  if (ownerIds.length === 0) return [];
  return seatControls(await tx.query(activeControls(ownerIds)));
}

export function readStandaloneSeatControls(
  tx: SqlTx,
  ownerIds: readonly string[],
  mode: 'fresh' | 'retry' = 'fresh'
): Promise<SeatControlChangedPayload[]> {
  if (mode === 'fresh') return querySeatControls(tx, ownerIds);
  return rememberRead(
    tx,
    `room-seat-controls:${JSON.stringify(ownerIds)}`,
    () => querySeatControls(tx, ownerIds),
    (value): value is SeatControlChangedPayload[] =>
      Array.isArray(value) &&
      value.every(
        (item: unknown) => seatControlChangedSchema.safeParse(item).success
      )
  );
}

export async function readOpeningSeatControls(
  tx: SqlTx,
  gameId: string,
  ownerIds: readonly string[]
): Promise<SeatControlChangedPayload[] | null> {
  assert.positive(ownerIds.length, 'a match has players');
  const rows = await tx.query(sql<SeatControlRow>`
    SELECT controls.owner_id, controls.client_id, controls.token_hash, controls.epoch
    FROM chess_multiplayer_games AS g
    LEFT JOIN (${activeControls(ownerIds)}) AS controls ON TRUE
    WHERE g.id = ${gameId} AND g.deleted_at IS NULL
      AND g.revision = 0 AND g.outcome = 'ongoing'`);
  return rows.length === 0 ? null : seatControls(rows);
}

function seatControls(
  rows: readonly SeatControlRow[]
): SeatControlChangedPayload[] {
  const controls: SeatControlChangedPayload[] = [];
  for (const row of rows) {
    if (
      row.owner_id === null ||
      row.client_id === null ||
      row.token_hash === null ||
      row.epoch === null ||
      row.epoch <= 0
    )
      continue;
    controls.push({
      ownerId: row.owner_id,
      clientId: row.client_id,
      tokenHash: row.token_hash,
      epoch: row.epoch,
    });
  }
  return controls;
}
