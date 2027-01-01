import sql from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { MultiplayerControlArgs } from './multiplayer-device-control';

type ControlRow = {
  readonly epoch: number | null;
  readonly deleted_at: string | null;
  readonly matches: number;
};

async function queryControl(
  tx: MutationDb,
  ownerId: string,
  clientId: string | undefined,
  token: string | undefined
) {
  const tokenHash = token === undefined ? null : sha256Hex(token);
  const [row] = await tx.query(sql<ControlRow>`
    SELECT c.epoch, c.deleted_at,
      CASE WHEN c.client_id = ${clientId ?? null} AND c.token_hash = ${tokenHash}
        THEN 1 ELSE 0 END AS matches
    FROM chess_multiplayer_device_control AS c
    WHERE c.owner_id = ${ownerId}`);
  return { row, tokenHash };
}

export type PreparedSearchControl = Awaited<ReturnType<typeof queryControl>>;
type ControlReads = Map<string | undefined, Promise<PreparedSearchControl>>;

export async function readPreparedSearchControl(
  tx: MutationDb,
  ownerId: string,
  args: MultiplayerControlArgs & {
    readonly requestId: string;
    readonly phase: 'prepare' | 'activate';
  }
): Promise<PreparedSearchControl> {
  const { clientId, token } = args.spaceControl ?? {};
  const key = JSON.stringify([ownerId, args.requestId, args.phase, clientId]);
  const byToken = await rememberRead(
    tx,
    `prepared-search-control:${key}`,
    async (): Promise<ControlReads> => new Map(),
    (value): value is ControlReads => value instanceof Map
  );
  const previous = byToken.get(token);
  if (previous !== undefined) return previous;
  const read = queryControl(tx, ownerId, clientId, token);
  byToken.set(token, read);
  return read;
}
