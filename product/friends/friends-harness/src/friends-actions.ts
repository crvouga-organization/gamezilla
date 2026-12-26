import sql from '@platform/sql-shared/sql';
import { searchUsername } from '@product/search-harness/search-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { expectShellShown } from '@product/test-world-harness/driver-gestures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorLocalSql } from '@product/test-world-harness/identity';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { USER_SEARCH_DEBOUNCE_MS } from '@product/user-search-shared/user-search-types';

const WAIT_MS = 10_000;
const HIDDEN_MS = 5_000;

export const acceptFriendRequest = scenarioAction({
  name: 'acceptFriendRequest',
  act: async (s, actorId: string, fromUsername: string) => {
    const ui = await actorUi(s, actorId);
    await expectShellShown(ui);
    const shownAccept = ui.get(
      Handles.notificationsFriendRequestAccept(actorUsername(s, fromUsername))
    );
    if (await shownAccept.isVisible()) {
      s.harness.heal(`${actorId}:events`, 'server-a');
      await shownAccept.tap();
      await s.session.waitForIdle();
      return;
    }
    await ui.get(Handles.tabNotifications).tap();
    const card = Handles.notificationsFriendRequestCard(
      actorUsername(s, fromUsername)
    );
    await ui.get(card).expect.visible({ timeoutMs: WAIT_MS });
    await ui.get(card).tap({ timeoutMs: WAIT_MS });
    const accept = Handles.notificationsFriendRequestAccept(
      actorUsername(s, fromUsername)
    );
    await ui.get(accept).tap({ timeoutMs: WAIT_MS });
    await ui.get(accept).expect.hidden({ timeoutMs: HIDDEN_MS });
    await ui.get(card).expect.hidden({ timeoutMs: HIDDEN_MS });
  },
});

export const declineFriendRequest = scenarioAction({
  name: 'declineFriendRequest',
  act: async (s, actorId: string, fromUsername: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.tabNotifications).tap({ timeoutMs: WAIT_MS });
    const card = Handles.notificationsFriendRequestCard(
      actorUsername(s, fromUsername)
    );
    await ui.get(card).expect.visible({ timeoutMs: WAIT_MS });
    await ui.get(card).tap({ timeoutMs: WAIT_MS });
    const decline = Handles.notificationsFriendRequestDecline(
      actorUsername(s, fromUsername)
    );
    await ui.get(decline).tap({ timeoutMs: WAIT_MS });
    await ui.get(decline).expect.hidden({ timeoutMs: HIDDEN_MS });
    await ui.get(card).expect.hidden({ timeoutMs: HIDDEN_MS });
  },
});

export const cancelFriendRequest = scenarioAction({
  name: 'cancelFriendRequest',
  act: async (s, actorId: string, toUsername: string) => {
    const ui = await actorUi(s, actorId);
    const cancel = Handles.friendCancel(actorUsername(s, toUsername));
    await ui.get(cancel).expect.visible({ timeoutMs: WAIT_MS });
    await ui.get(cancel).tap({ timeoutMs: WAIT_MS });
    await ui.get(cancel).expect.hidden({ timeoutMs: HIDDEN_MS });
  },
});

async function openFriendProfile(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<void> {
  const ui = await actorUi(s, actorId);
  await expectShellShown(ui, WAIT_MS);
  if (
    !(await ui.get(Handles.tabProfile).isVisible()) &&
    (await ui.get(Handles.navBack).isVisible())
  ) {
    await ui.get(Handles.navBack).tap();
  }
  await ui.get(Handles.tabProfile).tap();
  await ui
    .get(Handles.profileFriendsStats)
    .expect.visible({ timeoutMs: WAIT_MS });
  await ui.get(Handles.profileFriendsStats).tap();
  await s.session.waitForIdle();
  const row = Handles.friendsListRow(actorUsername(s, username));
  await ui.get(row).expect.visible({ timeoutMs: WAIT_MS });
  await ui.get(row).tap({ timeoutMs: WAIT_MS });
  await ui
    .get(Handles.friendStatusFriends(actorUsername(s, username)))
    .expect.visible({
      timeoutMs: WAIT_MS,
    });
}

export const removeFriend = scenarioAction({
  name: 'removeFriend',
  act: async (s, actorId: string, username: string) => {
    const ui = await actorUi(s, actorId);
    await openFriendProfile(s, actorId, username);
    await ui.get('header-overflow-menu').tap({ timeoutMs: WAIT_MS });
    const remove = Handles.friendRemove(actorUsername(s, username));
    await ui.get(remove).tap({ timeoutMs: WAIT_MS });
    const confirm = Handles.friendRemoveConfirm(actorUsername(s, username));
    await ui.get(confirm).tap({ timeoutMs: WAIT_MS });
    await ui
      .get(Handles.friendRemoveSuccess(actorUsername(s, username)))
      .expect.visible({ timeoutMs: WAIT_MS });
    await ui
      .get(Handles.friendRemoveDone(actorUsername(s, username)))
      .tap({ timeoutMs: WAIT_MS });
    await ui
      .get(Handles.friendRemoveSuccess(actorUsername(s, username)))
      .expect.hidden({ timeoutMs: HIDDEN_MS });
    await ui.get(Handles.navBack).tap({ timeoutMs: WAIT_MS });
    await pollUntil(
      s,
      async () =>
        (await s.actors.get(actorId)?.currentPath()) === '/profile/friends'
          ? true
          : null,
      { maxMs: WAIT_MS, description: 'the friends list after removal' }
    );
    await ui
      .get(Handles.friendsListRow(actorUsername(s, username)))
      .expect.hidden({
        timeoutMs: HIDDEN_MS,
      });
  },
});

export const unblockFriend = scenarioAction({
  name: 'unblockFriend',
  act: async (s, actorId: string, username: string) => {
    await Promise.resolve(searchUsername.act(s, actorId, username));
    const ui = await actorUi(s, actorId);
    const unblock = Handles.friendUnblock(actorUsername(s, username));
    try {
      await pollUntil(
        s,
        async () => ((await ui.get(unblock).isVisible()) ? true : null),
        {
          maxMs: WAIT_MS,
          stepMs: USER_SEARCH_DEBOUNCE_MS,
          description: `unblock ${username}`,
        }
      );
    } catch (error) {
      const name = actorUsername(s, username);
      const html = (await ui.snapshotHtml()) ?? '';
      const local = actorLocalSql(s, actorId);
      const blocks =
        local === null
          ? null
          : await local.query(
              sql<{
                readonly blocker_id: string;
                readonly blocked_id: string;
                readonly deleted_at: string | null;
                readonly created_at: string | null;
              }>`SELECT blocker_id, blocked_id, deleted_at, created_at FROM friends_blocks`
            );
      const profiles =
        local === null
          ? null
          : await local.query(
              sql<{
                readonly id: string;
                readonly username: string;
              }>`SELECT id, username FROM profile`
            );
      const requests =
        local === null
          ? null
          : await local.query(
              sql<{
                readonly from_user_id: string;
                readonly to_user_id: string;
                readonly status: string;
                readonly deleted_at: string | null;
              }>`SELECT from_user_id, to_user_id, status, deleted_at FROM friends_requests`
            );
      const server = s.harness.serverSql.sqlClient;
      const serverBlocks = await server.query(
        sql<{
          readonly blocker_id: string;
          readonly blocked_id: string;
          readonly deleted_at: string | null;
          readonly created_at: string | null;
        }>`SELECT blocker_id, blocked_id, deleted_at, created_at FROM friends_blocks`
      );
      const serverRequests = await server.query(
        sql<{
          readonly from_user_id: string;
          readonly to_user_id: string;
          readonly status: string;
          readonly deleted_at: string | null;
        }>`SELECT from_user_id, to_user_id, status, deleted_at FROM friends_requests`
      );
      const serverProfiles = await server.query(
        sql<{
          readonly id: string;
          readonly username: string;
        }>`SELECT id, username FROM profile`
      );
      const mutations =
        local === null
          ? null
          : await local.query(
              sql<{
                readonly id: string;
                readonly name: string;
                readonly deleted_at: string | null;
              }>`SELECT id, name, deleted_at FROM sync_engine_mutations`
            );
      const rejections =
        local === null
          ? null
          : await local.query(
              sql<{
                readonly mutation_id: string;
                readonly code: string;
                readonly message: string;
              }>`SELECT mutation_id, code, message FROM sync_engine_write_rejections`
            );
      await Bun.write(
        '/tmp/unblock-debug.json',
        JSON.stringify(
          {
            debug: 'unblock-missing',
            actorId,
            username,
            name,
            visible: {
              unblock: await ui.get(unblock).isVisible(),
              add: await ui.get(Handles.friendAdd(name)).isVisible(),
              result: await ui.get(Handles.searchUserResult(name)).isVisible(),
              empty: await ui.get(Handles.searchEmpty).isVisible(),
              loading: await ui.get(Handles.searchLoading).isVisible(),
              needsConnection: await ui
                .get(Handles.searchNeedsConnection)
                .isVisible(),
              denied: await ui.get(Handles.searchDenied).isVisible(),
              friends: await ui
                .get(Handles.friendStatusFriends(name))
                .isVisible(),
              cancel: await ui.get(Handles.friendCancel(name)).isVisible(),
              confirm: await ui.get(Handles.friendConfirm(name)).isVisible(),
            },
            blocks,
            profiles,
            requests,
            serverBlocks,
            serverRequests,
            serverProfiles,
            mutations,
            rejections,
            html,
          },
          null,
          2
        )
      );
      throw error;
    }
    await ui.get(unblock).tap({ timeoutMs: WAIT_MS });
    await ui.get(unblock).expect.hidden({ timeoutMs: HIDDEN_MS });
  },
});

async function closeShownRequest(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  const ui = await actorUi(s, actorId);
  for (const other of s.actors.keys()) {
    if (other === actorId) continue;
    const decline = Handles.notificationsFriendRequestDecline(
      actorUsername(s, other)
    );
    if (!(await ui.get(decline).isVisible())) continue;
    await ui.key('escape');
    await ui.get(decline).expect.hidden({ timeoutMs: HIDDEN_MS });
    return;
  }
}

export const openFriendsList = scenarioAction({
  name: 'openFriendsList',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await expectShellShown(ui, WAIT_MS);
    await closeShownRequest(s, actorId);
    if (
      !(await ui.get(Handles.tabProfile).isVisible()) &&
      (await ui.get(Handles.navBack).isVisible())
    ) {
      await ui.get(Handles.navBack).tap();
    }
    await ui.get(Handles.tabProfile).tap();
    await ui.get(Handles.profileFriendsStats).expect.visible({
      timeoutMs: WAIT_MS,
    });
    await ui.get(Handles.profileFriendsStats).tap();
    await s.session.waitForIdle();
    await expectShellShown(ui, WAIT_MS);
  },
});

export const addFriend = scenarioAction({
  name: 'addFriend',
  act: async (s, actorId: string, username: string) => {
    const ui = await actorUi(s, actorId);
    const add = Handles.friendAdd(actorUsername(s, username));
    await pollUntil(
      s,
      async () => ((await ui.get(add).isVisible()) ? true : null),
      {
        maxMs: WAIT_MS,
        stepMs: USER_SEARCH_DEBOUNCE_MS,
        description: `add ${username}`,
      }
    );
    await ui.get(add).tap();
  },
});

export const openFriendLiveSpace = scenarioAction({
  name: 'openFriendLiveSpace',
  act: async (s, actorId: string, hostAccountId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.friendLiveSpace(hostAccountId)).tap();
    await ui.get(Handles.spaceJoin).expect.visible({ timeoutMs: WAIT_MS });
  },
});

export const searchUntilAddOffered = scenarioAction({
  name: 'searchUntilAddOffered',
  act: async (s, actorId: string, username: string, maxMs: number) => {
    const ui = await actorUi(s, actorId);
    await pollUntil(
      s,
      async () => {
        await Promise.resolve(searchUsername.act(s, actorId, username));
        return (await ui
          .get(Handles.friendAdd(actorUsername(s, username)))
          .isVisible())
          ? true
          : null;
      },
      { maxMs, description: `search offers to add ${username}` }
    );
  },
});

export const FRIENDS_HARNESS_ACTIONS = [
  searchUntilAddOffered,
  openFriendLiveSpace,
  addFriend,
  acceptFriendRequest,
  declineFriendRequest,
  cancelFriendRequest,
  removeFriend,
  unblockFriend,
  openFriendsList,
];
