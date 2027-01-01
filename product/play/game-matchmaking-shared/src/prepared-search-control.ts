import sql from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { MultiplayerControlArgs } from './multiplayer-device-control';

const OTHER_CONTROLLER = -1;

type ControlRow = {
  readonly epoch: number | null;
  readonly deleted_at: string | null;
  readonly matches: 0 | 1 | typeof OTHER_CONTROLLER;
};

type PreviousController = {
  readonly client_id: string;
  readonly token_hash: string;
  readonly current_id: string | null;
};

export async function readCompetingController(
  tx: MutationDb,
  ownerId: string,
  epoch: number
) {
  const [prior] = await tx.query(sql<PreviousController>`
    SELECT c.client_id, c.token_hash, o.current_id
    FROM chess_multiplayer_device_control AS c
    LEFT JOIN matchmaking_owners AS o ON o.id = c.owner_id
    WHERE c.owner_id = ${ownerId} AND c.epoch = ${epoch} AND c.deleted_at IS NULL
      AND c.client_id <> '' AND c.token_hash <> ''`);
  if (prior === undefined || !/^[0-9a-f]{64}$/.test(prior.token_hash))
    return undefined;
  const proof = sha256Hex(
    JSON.stringify([prior.client_id, prior.token_hash, prior.current_id])
  );
  return { ...prior, proof };
}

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
        THEN 1
        WHEN c.client_id <> ${clientId ?? null} AND c.token_hash <> ${tokenHash}
        THEN ${OTHER_CONTROLLER} ELSE 0 END AS matches
    FROM chess_multiplayer_device_control AS c
    WHERE c.owner_id = ${ownerId}`);
  const previous =
    row?.matches === OTHER_CONTROLLER && row.epoch !== null
      ? await readCompetingController(tx, ownerId, row.epoch)
      : undefined;
  const transfer =
    previous?.client_id === clientId || previous?.token_hash === tokenHash
      ? undefined
      : previous;
  return { row, tokenHash, transfer };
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
