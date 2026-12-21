import { accountSyncActor } from '@libs/auth-shared-ts/auth-context';
import type { FriendRequest } from '@libs/friends-shared-ts/friends-types';
import { FRIENDS_TOPIC_MAP } from '@libs/friends-shared-ts/topic-map';
import { NotificationsError } from '@libs/notifications-shared-ts/notifications-errors';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { applyAcceptFriendRequest } from './apply-accept-friend-request';
import { applyCancelFriendRequest } from './apply-cancel-friend-request';
import { applyDeclineFriendRequest } from './apply-decline-friend-request';

export type FriendsNotificationsActionArgs = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly actionId: string;
  readonly requestId: string;
};

export type FriendsNotificationsActionResult = {
  readonly userIds: readonly string[];
  readonly tables: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
};

function collectCapturedRows(
  capture: WriteCaptureSnapshot,
  tables: readonly string[]
): Record<string, readonly QueryRow[]> | undefined {
  if (tables.length === 0) return undefined;
  const rows: Record<string, readonly QueryRow[]> = {};
  for (const table of tables) {
    const images = capture.images[table];
    if (images === undefined || images.length === 0) return undefined;
    rows[table] = images;
  }
  return rows;
}

function publishableProfiles(
  profiles: readonly QueryRow[]
): readonly QueryRow[] | undefined {
  if (profiles.length === 0) return undefined;
  const named = profiles.filter(
    (row) => typeof row['username'] === 'string' && row['username'].length > 0
  );
  return named.length === profiles.length ? named : undefined;
}

function friendsActionResult(
  request: FriendRequest,
  capture: WriteCaptureSnapshot,
  profiles?: readonly QueryRow[]
): FriendsNotificationsActionResult {
  const capturedTables = capture.tables.filter(
    (table) => table in FRIENDS_TOPIC_MAP
  );
  const tables =
    profiles === undefined
      ? capturedTables
      : [...new Set([...capturedTables, 'profile'])].sort();
  const capturedRows = collectCapturedRows(capture, capturedTables);
  const namedProfiles =
    profiles === undefined ? undefined : publishableProfiles(profiles);
  const rows =
    capturedRows === undefined ||
    (profiles !== undefined && namedProfiles === undefined)
      ? undefined
      : namedProfiles === undefined
        ? capturedRows
        : { ...capturedRows, profile: namedProfiles };
  return {
    userIds: [request.fromUserId, request.toUserId],
    tables,
    ...(rows === undefined ? {} : { rows }),
  };
}

export class FriendsNotificationsActionHandler {
  constructor(
    private readonly tx: SqlTx,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    }
  ) {}

  private mutationEnv(args: FriendsNotificationsActionArgs): MutationEnv {
    const now = () => new Date(this.time.clock.now());
    return {
      ...accountSyncActor({ accountId: args.actorId, deviceId: args.deviceId }),
      now,
      serverNow: now,
      createId: this.time.createId,
    };
  }

  private async getRequest(requestId: string): Promise<FriendRequest> {
    const rows = await this.tx.query<{
      readonly id: string;
      readonly from_user_id: string;
      readonly to_user_id: string;
      readonly status: FriendRequest['status'];
      readonly created_at: string;
      readonly updated_at: string;
      readonly responded_at: string | null;
    }>(sql`
      SELECT id, from_user_id, to_user_id, status, created_at, updated_at, responded_at
      FROM friends_requests WHERE id = ${requestId}
    `);
    const request = rows[0];
    if (request === undefined) {
      throw new Error(`Friend request not found: ${requestId}`);
    }
    return {
      id: request.id,
      fromUserId: request.from_user_id,
      toUserId: request.to_user_id,
      status: request.status,
      createdAt: request.created_at,
      updatedAt: request.updated_at,
      respondedAt: request.responded_at,
    };
  }

  private readFriendProfiles(
    request: FriendRequest
  ): Promise<readonly QueryRow[]> {
    return new Promise<readonly QueryRow[]>((resolve) => {
      resolve(
        this.tx.query(sql<QueryRow>`
      SELECT
        id,
        created_at,
        updated_at,
        username,
        username_norm,
        avatar_config,
        username_changed_at,
        account_kind,
        deleted_at
      FROM profile
      WHERE id IN (${request.fromUserId}, ${request.toUserId})
      ORDER BY id
    `)
      );
    });
  }

  async handle(
    args: FriendsNotificationsActionArgs
  ): Promise<FriendsNotificationsActionResult> {
    const env = this.mutationEnv(args);

    if (args.actionId === 'accept') {
      const capture = await applyAcceptFriendRequest(
        this.tx,
        env,
        args.requestId
      );
      const request = await this.getRequest(args.requestId);
      const profiles = await this.readFriendProfiles(request);
      return friendsActionResult(request, capture, profiles);
    }
    if (args.actionId === 'decline') {
      const capture = await applyDeclineFriendRequest(
        this.tx,
        env,
        args.requestId
      );
      return friendsActionResult(
        await this.getRequest(args.requestId),
        capture
      );
    }
    if (args.actionId === 'cancel') {
      const capture = await applyCancelFriendRequest(
        this.tx,
        env,
        args.requestId
      );
      return friendsActionResult(
        await this.getRequest(args.requestId),
        capture
      );
    }
    throw new NotificationsError(
      'NOTIFICATIONS_UNKNOWN_ACTION',
      `Unknown friends notification action: ${args.actionId}`
    );
  }
}
