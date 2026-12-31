import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

type FriendshipRows = typeof import('./friendship-rows')['friendshipRows'];

const loaded: { friendshipRows?: FriendshipRows } = {};

export async function preloadFriendshipRows(): Promise<FriendshipRows> {
  const { friendshipRows } = await import('./friendship-rows');
  loaded.friendshipRows = friendshipRows;
  return friendshipRows;
}

export const friendships = defineQuery({
  hydrates: ['friends_friendships', 'profile'],
  name: 'friendships',
  changesWith: 'owner',
  async run(ctx) {
    const actor = ctx.env.actorId;
    const rows = await requestReadSharing.shareRows(
      ctx.db,
      'friends_friendships',
      `friendships_bundle:${actor}`,
      async () => {
        const friendshipRows =
          loaded.friendshipRows ?? (await preloadFriendshipRows());
        return ctx.db.query(friendshipRows(actor));
      }
    );
    return splitRows(rows);
  },
});

function splitRows(rows: readonly Record<string, unknown>[]) {
  const friendships = [];
  const profiles = [];
  for (const row of rows) {
    const { id, created_at, deleted_at } = row;
    if (row['row_kind'] === 'friendship') {
      const { user_low, user_high, source_request_id } = row;
      friendships.push({
        id,
        user_low,
        user_high,
        created_at,
        source_request_id,
        deleted_at,
      });
    } else {
      const {
        username,
        username_norm,
        avatar_config,
        username_changed_at,
        account_kind,
      } = row;
      profiles.push({
        id,
        created_at,
        username,
        username_norm,
        avatar_config,
        username_changed_at,
        account_kind,
        deleted_at,
      });
    }
  }
  return { friends_friendships: friendships, profile: profiles };
}
