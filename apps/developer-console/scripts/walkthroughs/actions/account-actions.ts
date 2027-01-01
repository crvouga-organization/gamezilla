import { openTab } from '@product/app-shell-harness/journey-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import { harnessIdpAccountId } from '@product/test-world-harness/idp';
import type { Director, Player } from '@product/walkthrough-harness/director';

export async function loadAppOnDevices(
  d: Pick<Director, 'all' | 'together'>,
  load: (p: Player) => Promise<void>
) {
  // Only app boot and provider returns load in pairs. Keep A and B together
  // for shared-account races and leave all contexts live for the next step.
  const ids = d.all;
  const simultaneous = 2;
  for (let i = 0; i < ids.length; i += simultaneous)
    await d.together(ids.slice(i, i + simultaneous), load);
}

export async function selectAccount(
  p: Player,
  method: typeof H.authMethodApple | typeof H.authMethodGoogle,
  email: string
) {
  await p.hit(method);
  await p.hit('oauth-mock-account-' + harnessIdpAccountId(email));
  await p.see('oauth-mock-allow');
}
type SignInPlayer = Pick<Player, 'hit' | 'see'> & {
  page: Pick<Player['page'], 'waitForURL'>;
};

export async function finishSignIn(p: SignInPlayer, web: string) {
  // The provider and SSO callback are separate documents. Start the toast
  // assertion on the returning app screen, after the callback has completed.
  await p.page.waitForURL(
    (url) => url.origin === web && url.pathname !== '/sso-callback',
    { waitUntil: 'commit', timeout: 30_000 }
  );
  await p.see(H.authSignedInDone);
  await p.hit(H.authSignedInDone);
}

export async function grantAccess(p: SignInPlayer, web: string) {
  await p.hit('oauth-mock-allow');
  await finishSignIn(p, web);
}
export async function saveHandle(p: Player, origin: 'spaces' | 'editor') {
  await p.ui.get(H.profileUsernameInput).input(p.handle);
  await p.hit(H.profileUsernameSave);
  await p.see(H.profileUsernameSaved, 'Saved');
  await p.hit(H.profileUsernameCancel);
  if (origin === 'editor') {
    await p.see(H.profileEditUsername);
    await p.hit(H.navBack);
  } else {
    await p.see(H.tabProfile);
    await p.hit(H.tabProfile);
  }
  await p.see(H.profileDisplayUsername, p.handle);
}

export async function fromSpaces(d: Director) {
  await d.step(
    ['sign-in', 'Spaces', d.all],
    'Choose sign-in from Spaces on each device',
    'Guests can choose a sign-in method without opening the account settings',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('lobby-sign-in');
        await p.see(H.authMethodGoogle);
        await p.see(H.authMethodApple);
      })
  );
  await d.step(
    ['consent', 'Accounts', d.all],
    'Choose three separate Google accounts',
    'Each person reaches their own consent screen',
    () =>
      d.together(d.all, (p) => selectAccount(p, H.authMethodGoogle, p.email))
  );
  await d.step(
    ['complete', 'Accounts', d.all],
    'Return to Spaces after consent',
    'Each new account is invited to complete its profile',
    () =>
      loadAppOnDevices(d, async (p) => {
        await grantAccess(p, d.stack.web);
        await openTab(p.ui, H.tabSpaces);
        await p.see('lobby-complete-profile');
      })
  );
  await d.step(
    ['names', 'Profiles', d.all],
    'Use Complete your profile to choose recognizable handles',
    'Each editor opens and the saved username appears on the correct profile',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('lobby-complete-profile');
        await p.see(H.profileUsernameInput);
        await saveHandle(p, 'spaces');
      })
  );
}

export async function blockContact(
  d: Director,
  action: 'block' | 'harassment'
) {
  const report = action === 'harassment';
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
    report ? 'Choose Report and block' : 'Choose Block',
    'A confirmation protects the friendship from an accidental tap',
    async () => {
      await a.page.getByRole('button', { name: 'More', exact: true }).click();
      await a.hit(report ? H.friendReport(b.handle) : H.friendBlock(b.handle));
      if (report) {
        await a.hit(H.friendReportReason(action));
      }
      await a.see(H.friendBlockConfirm(b.handle));
    }
  );
  await d.step(
    ['blocked', 'Safety', 'A'],
    report ? 'Report harassment and block Basil' : 'Block Basil',
    'The friendship disappears on both sides',
    async () => {
      await a.hit(H.friendBlockConfirm(b.handle));
      await a.see(
        H.friendBlockSuccess(b.handle),
        report ? 'Report queued and player blocked' : undefined
      );
      await b.absent(H.friendStatusFriends(a.handle));
    }
  );
}
