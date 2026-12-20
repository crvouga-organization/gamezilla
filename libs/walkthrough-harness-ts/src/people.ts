import { harnessIdpAccountId } from '@libs/harness-ts/idp';
import { signOut } from '@libs/runtime-harness-ts/account-gestures';
import {
  appBooted,
  openSignInOptions,
} from '@libs/runtime-harness-ts/anonymous-gestures';
import { openTab } from '@libs/runtime-harness-ts/journey-gestures';
import { joinFromLink } from '@libs/runtime-harness-ts/space-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import { identityJourneys } from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import type { Director, Plan, Player } from './director';
import { host, presence } from './play';
export async function open(d: Director) {
  await d.step(
    ['open', 'Welcome', d.all],
    'Open fresh devices',
    'The guest shell offers spaces and a profile',
    () =>
      d.together(d.all, async (p) => {
        await p.goto('/');
        await appBooted(p.ui);
        await p.see(H.spaceStart);
      })
  );
}
export async function accounts(d: Director) {
  await authenticate(d);
  await nameProfiles(d);
}
export async function authenticate(d: Director, apple = false, shared = false) {
  await open(d);
  await d.step(
    ['consent', 'Accounts', d.all],
    shared
      ? 'Use Alice’s account on devices A and B'
      : apple
        ? 'Continue with Apple'
        : 'Choose separate Google accounts',
    'Local identity consent appears for each account',
    () =>
      d.together(d.all, async (p) => {
        await openSignInOptions(p.ui);
        await p.hit(apple ? H.authMethodApple : H.authMethodGoogle);
        await p.hit(
          'oauth-mock-account-' +
            harnessIdpAccountId(
              shared && p.id === 'B' ? d.actor('A').email : p.email
            )
        );
        await p.see('oauth-mock-allow');
      })
  );
  await d.step(
    ['login', 'Accounts', d.all],
    'Grant access',
    shared
      ? 'Devices A and B show Alice’s account'
      : 'Each browser returns to its own account',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('oauth-mock-allow');
        await p.see(H.authSignedInDone);
        await p.hit(H.authSignedInDone);
        await p.see(H.accountSignOut);
        await p.see(
          H.accountSignInMethod(apple ? 'apple' : 'google'),
          shared && p.id === 'B' ? d.actor('A').email : p.email
        );
      })
  );
}
async function nameProfiles(d: Director) {
  await d.step(
    ['names', 'Profiles', d.all],
    'Choose public handles',
    'The saved names appear on the corresponding profiles',
    () =>
      d.together(d.all, async (p) => {
        await openTab(p.ui, H.tabProfile);
        await p.hit(H.profileEdit, H.profileEditUsername);
        await p.ui.get(H.profileUsernameInput).input(p.handle);
        await p.hit(H.profileUsernameSave);
        await p.see(H.profileUsernameSaved, 'Saved');
        await p.hit(H.profileUsernameCancel);
        await openTab(p.ui, H.tabProfile);
        await p.see(H.profileDisplayUsername, p.handle);
      })
  );
}
export async function search(p: Player, name: string) {
  await openTab(p.ui, H.tabSearch);
  await p.ui.get(H.searchInput).input(name);
  await p.see(H.searchUserResult(name));
}
export async function request(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['search', 'Friends', 'A'],
    'Look up Basil',
    'Only Alice initiates a request',
    async () => {
      await Promise.all([
        search(a, b.handle),
        d.together(d.all.slice(1), async (p) => {
          await openTab(p.ui, H.tabNotifications);
          await p.see(H.notificationsFilterAll);
        }),
      ]);
      await a.see(H.friendAdd(b.handle));
    }
  );
  await d.step(
    ['pending', 'Friends', 'A'],
    'Send a friend request',
    'Basil receives the request. Independent inboxes stay clear.',
    async () => {
      await a.hit(H.friendAdd(b.handle));
      await b.see(H.notificationsFriendRequestCard(a.handle));
      await a.see(H.friendCancel(b.handle));
      await d.together(d.all.slice(2), (p) =>
        p.absent(H.notificationsFriendRequestCard(a.handle))
      );
    }
  );
}
export async function friends(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await request(d);
  await d.step(
    ['accept', 'Friends', 'B'],
    'Accept in the inbox',
    'Alice sees the friendship and Basil has no pending decision',
    async () => {
      await b.hit(
        H.notificationsFriendRequestCard(a.handle),
        H.notificationsFriendRequestAccept(a.handle)
      );
      await b.absent(H.notificationsFriendRequestAccept(a.handle));
      await a.see(H.friendStatusFriends(b.handle));
    }
  );
  await d.step(
    ['friends', 'Friends', 'AB'],
    'Check both ends of the friendship',
    'Alice receives an acceptance. Basil sees Alice as a friend.',
    async () => {
      await openTab(a.ui, H.tabNotifications);
      await a.see(H.notificationsFriendAcceptedCard(b.handle));
      await search(b, a.handle);
      await b.see(H.friendStatusFriends(a.handle));
    }
  );
}

export async function readNotice(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  const receipt = H.notificationsFriendAcceptedCard(b.handle);
  await d.step(
    ['read', 'Inbox', 'A'],
    'Open the acceptance notice',
    'The notice leads to Basil’s profile and records a read receipt',
    async () => {
      await a.hit(receipt);
      await a.see(H.friendStatusFriends(b.handle));
      await a.hit(H.navBack);
      await a.see(H.tabNotifications);
      await a.hit(H.tabNotifications);
      await a.see(receipt);
      await a.verify('Read receipt', async () => {
        await expect(a.loc(receipt)).toHaveAttribute(
          'data-inbox-state',
          'opened',
          { timeout: 15000 }
        );
        return 'Opened';
      });
    }
  );
  await archiveReceipt(d, receipt);
}
async function archiveReceipt(d: Director, receipt: string) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['archive', 'Inbox', 'A'],
    'Archive the acceptance',
    'The receipt leaves the inbox without changing Basil’s friendship',
    async () => {
      await a.hit(H.notificationsCardMenu(receipt));
      const archive = a.page.getByText('Archive', { exact: true });
      await expect(archive).toBeVisible();
      await archive.click();

      await a.absent(receipt);
      await b.see(H.friendStatusFriends(a.handle));
    }
  );
  await d.step(
    ['archived', 'Inbox', 'A'],
    'Browse archived notices',
    'The archived receipt is present and has no pending decision',
    async () => {
      await a.hit(H.notificationsFilterArchived);
      await a.see(receipt);
      await a.absent(H.notificationsFriendRequestAccept(b.handle));
    }
  );
  await d.step(
    ['all', 'Inbox', 'A'],
    'Return to the inbox',
    'The receipt stays archived',
    async () => {
      await a.hit(H.notificationsFilterAll);
      await a.absent(receipt);
    }
  );
}
export async function visitFriend(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  const live = b.page.locator('[data-testid^=friend-live-space-]:visible');
  await d.step(
    ['list', 'Presence', 'B'],
    'Find Alice in the friends list',
    'Alice is a friend and has no live space',
    async () => {
      await openTab(b.ui, H.tabProfile);
      await b.hit(H.profileFriendsStats);
      await b.see(H.friendsListRow(a.handle));
      await b.verify('No live space', async () => {
        await expect(live).toHaveCount(0);
        return 'No join control';
      });
    }
  );
  await d.step(
    ['live', 'Presence', 'A'],
    'Start hosting while Basil watches',
    'Alice’s live space becomes joinable from Basil’s list',
    async () => {
      await host(a);
      await b.verify('One joinable friend', async () => {
        await expect(live).toHaveCount(1, { timeout: 15000 });
        return await live.innerText();
      });
    }
  );
  await d.step(
    ['preview', 'Presence', 'B'],
    'Inspect Alice’s space',
    'Basil is invited to join without being made a member yet',
    async () => {
      await live.click();
      await b.see(H.spaceJoin);
      await b.absent(H.spaceLeave);
    }
  );
  await d.step(
    ['join', 'Presence', 'B'],
    'Join from the friends list',
    'Both see two people and only Alice has host controls',
    async () => {
      await joinFromLink(b.ui);
      await b.see(H.spaceLeave);
      await b.absent(H.spaceStop);
      await d.together('AB', (p) => presence(p, 2));
    }
  );
}
export async function privacy(d: Director, keep = false) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['profile', 'Safety', 'A'],
    'Inspect Basil’s account',
    'The friendship is still active',
    async () => {
      await openTab(a.ui, H.tabProfile);
      await a.hit(H.profileFriendsStats, H.friendsListRow(b.handle));
      await a.see(H.friendStatusFriends(b.handle));
    }
  );
  await d.step(
    ['block', 'Safety', 'A'],
    'Choose Block',
    'A confirmation protects the friendship from an accidental tap',
    async () => {
      await a.page.getByRole('button', { name: 'More', exact: true }).click();
      await a.hit(H.friendBlock(b.handle));
      await a.see(H.friendBlockConfirm(b.handle));
    }
  );
  await d.step(
    ['blocked', 'Safety', 'A'],
    'Block Basil',
    'The friendship disappears on both sides',
    async () => {
      await a.hit(H.friendBlockConfirm(b.handle));
      await a.see(H.friendBlockSuccess(b.handle));
      await b.absent(H.friendStatusFriends(a.handle));
    }
  );
  if (keep) {
    await a.hit(H.friendBlockDone(b.handle));
    return;
  }
  await d.step(
    ['unblock', 'Safety', 'A'],
    'Unblock Basil on his profile',
    'Unblocking does not automatically restore a friendship',
    async () => {
      await a.hit(H.friendBlockDone(b.handle));
      await a.see(H.friendUnblock(b.handle));
      await a.hit(H.friendUnblock(b.handle));
      await a.see(H.friendAdd(b.handle));
      await a.absent(H.friendStatusFriends(b.handle));
    }
  );
}

async function claimHandle(d: Director) {
  await open(d);
  await d.step(
    ['draft', 'Profiles', d.all],
    'Both guests choose the same handle',
    'Both devices offer to save the new name',
    () =>
      d.together(d.all, async (p) => {
        await openTab(p.ui, H.tabProfile);
        await p.hit(H.profileEdit, H.profileEditUsername);
        await p.ui.get(H.profileUsernameInput).input('Chess_Fan_7');
        await p.see(H.profileUsernameSave);
      })
  );
  await d.step(
    ['claim', 'Profiles', d.all],
    'Save both names together',
    'Exactly one claim succeeds. The other guest sees a refusal.',
    async () => {
      await d.together(d.all, (p) => p.hit(H.profileUsernameSave));
      await d.together(d.all, (p) =>
        p.verify('A final answer replaces the pending state', async () => {
          const answer = p
            .loc(H.profileUsernameSaved)
            .or(p.loc(H.profileUsernameRefusal))
            .filter({ visible: true })
            .first();
          await expect(answer).toBeVisible({ timeout: 15000 });
          return answer.innerText();
        })
      );
      await checkClaim(d);
    }
  );
  await resolveClaim(d);
}
async function checkClaim(d: Director) {
  const [a, b] = [d.actor('A'), d.actor('B')];
  const first = await a.loc(H.profileUsernameSaved).isVisible();
  await (first ? a : b).see(H.profileUsernameSaved);
  const loser = first ? b : a;
  await loser.verify('Handle taken', async () => {
    const error = loser
      .loc(H.profileUsernameRefusal)
      .filter({ visible: true, hasText: 'Username is taken' })
      .first();
    await expect(error).toBeVisible();
    return error.innerText();
  });
}
async function resolveClaim(d: Director) {
  await d.step(
    ['resolve', 'Profiles', d.all],
    'Choose a different available name',
    'Each guest has a distinct saved name in lowercase',
    () =>
      d.together(d.all, async (p) => {
        const lost = !(await p.loc(H.profileUsernameSaved).isVisible());
        if (lost) {
          await p.ui.get(H.profileUsernameInput).input(p.handle);
          await p.hit(H.profileUsernameSave);
          await p.see(H.profileUsernameSaved);
        }
        await p.hit(H.profileUsernameCancel);
        await openTab(p.ui, H.tabProfile);
        await p.see(H.profileDisplayUsername, lost ? p.handle : 'chess_fan_7');
      })
  );
}

export const identities: Plan[] = [
  { spec: identityJourneys.claimHandle, perform: claimHandle },
  { spec: identityJourneys.offlineLogout, perform: offlineLogout },
  { spec: identityJourneys.everywhere, perform: everywhere },
];
async function offlineLogout(d: Director) {
  await accounts(d);
  const a = d.actor('A');
  await d.step(
    ['lost', 'Offline', 'A'],
    'Disconnect after saving the profile',
    'The account still shows the saved name',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(H.profileDisplayUsername, a.handle);
    }
  );
  await d.step(
    ['exit', 'Offline', 'A'],
    'Sign out on this device',
    'The account changes to a guest without reconnecting',
    async () => {
      await signOut(a.ui);
      await a.see(H.accountSignIn);
      await a.absent(H.accountSignOut);
    }
  );
  await d.step(
    ['return', 'Online', 'A'],
    'Reconnect and sign back into Google',
    'The same email and chosen handle return',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await a.hit(
        H.accountSignIn,
        H.authMethodGoogle,
        'oauth-mock-account-' + harnessIdpAccountId(a.email)
      );
      const consent = a.loc('oauth-mock-allow');
      const done = a.loc(H.authSignedInDone);
      const accountExit = a.loc(H.accountSignOut);
      await consent.or(done).or(accountExit).first().waitFor();
      if (await consent.isVisible()) await consent.click();
      await done.or(accountExit).first().waitFor();
      if (await done.isVisible()) await done.click();
      await a.see(H.accountSignInMethod('google'), a.email);
      await openTab(a.ui, H.tabProfile);
      await a.see(H.profileDisplayUsername, a.handle);
    }
  );
}
async function everywhere(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A'),
    b = d.actor('B'),
    c = d.actor('C');
  await d.step(
    ['confirm', 'Account', 'A'],
    'Review the scope of signing out',
    'The question appears only on Alice’s first device',
    async () => {
      await a.hit(H.accountSignOutEverywhere);
      await a.see(H.accountSignOutEverywhereConfirm);
      await d.together('BC', (p) =>
        p.absent(H.accountSignOutEverywhereConfirm)
      );
    }
  );
  await d.step(
    ['logout', 'Account', 'A'],
    'Confirm signing out everywhere',
    'Alice switches to a guest',
    async () => {
      await a.hit(H.accountSignOutEverywhereConfirm);
      await a.see(H.accountSignIn);
      await a.absent(H.accountSignOut);
    }
  );
  await d.step(
    ['check', 'Account', 'BC'],
    'Reopen both other account screens',
    'Alice is signed out on B while Clara remains signed in',
    async () => {
      await d.together('BC', async (p) => {
        await p.page.reload();
      });
      await b.see(H.accountSignIn);
      await b.absent(H.accountSignOut);
      await c.see(H.accountSignInMethod('google'), c.email);
      await c.see(H.accountSignOut);
    }
  );
}
