import { expect } from 'bun:test';
import {
  APP_VERSION_INSTALLED,
  openAbout,
  soundShownInSettings,
  versionShownInAbout,
} from '@product/app-shell-harness/app-settings';
import {
  currentDeviceMarked,
  devicesShown,
  openDevices,
} from '@product/profile-harness/account-devices';
import { ageUsername } from '@product/profile-harness/age-username';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  claimActorUsername,
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { openSettings } from '@product/test-world-harness/shell-actions';
import { existing } from './journey-account';
import { type Device, device, newSpace } from './journey-app';
import type { AppWorld, Path } from './journey-route';
import { type Transition, via } from './journey-route';

async function fill(d: Device, id: string, value: string) {
  const input = d.ui.get(id);
  await input.clear();
  await input.input(value);
  await d.text(id, value);
}
export async function refused(w: AppWorld): Promise<Path> {
  await w.s.apply(signInWithGoogle, 'bob');
  await w.s.apply(claimActorUsername, 'bob');
  const bob = await device(w, 'bob');
  const d = await device(w);
  await w.s.apply(signInWithGoogle, d.id);
  await w.s.apply(ageUsername, d.id);
  return {
    steps: [
      via('Opens Profile', 'App: Profile', async () => {
        await d.tab(H.tabProfile);
        await d.see(H.profileEdit);
      }),
      via(
        'Starts editing the profile',
        'Profile: Editing the profile',
        async () => {
          await d.hit(H.profileEdit);
          await d.hit(H.profileEditUsername);
          await d.see(H.profileUsernameInput);
        }
      ),
      via('Saves a taken username', 'Profile: Username taken', async () => {
        await fill(d, H.profileUsernameInput, 'bob');
        await d.hit(H.profileUsernameSave);
        await d.text(H.profileUsernameRefusal, 'Username is taken');
      }),
      via(
        'Changes the refused username',
        'Profile: Editing the profile',
        async () => {
          await fill(d, H.profileUsernameInput, 'alice_club');
          await d.hidden(H.profileUsernameRefusal);
        }
      ),
      via('Saves an allowed profile', 'Profile: Profile saved', async () => {
        await d.hit(H.profileUsernameSave);
        await d.text(H.profileUsernameSaved, 'Saved');
      }),
      via(
        'Returns to their profile',
        'Profile: Viewing the profile',
        async () => {
          await d.hit(H.profileUsernameCancel);
          await d.hit(H.navBack);
          await d.see(H.profileEdit);
        }
      ),
    ],
    ends: {
      'Profile: Viewing the profile': async () => {
        await d.text(H.profileDisplayUsername, '@alice_club');
        await bob.tab(H.tabProfile);
        await bob.text(H.profileDisplayUsername, '@bob');
      },
    },
  };
}
async function probeDeviceState(d: Device, stage: string) {
  const { default: sql } = await import('@platform/sql-shared/sql');
  const { actorLocalSql, serverKnowsDeviceAs } = await import('@product/test-world-harness/identity');
  const peer = 'laptop';
  const a = await signedInAccountOf(d.s, d.id);
  const first = await d.s.actors.get(d.id)?.deviceId();
  const second = await d.s.actors.get(peer)?.deviceId();
  const accounts = [await serverKnowsDeviceAs(d.s, d.id) === a, await serverKnowsDeviceAs(d.s, peer) === a];
  const counts = [];
  for (const db of [d.s.harness.serverSql.sqlClient, actorLocalSql(d.s, d.id), actorLocalSql(d.s, peer)]) {
    counts.push(await db?.query(sql`SELECT (SELECT count(*) FROM auth_devices WHERE user_id = ${a} AND deleted_at IS NULL) AS devices, (SELECT count(*) FROM auth_account_devices WHERE user_id = ${a} AND deleted_at IS NULL) AS memberships`));
  }
  console.log('[device-test]', stage, Boolean(first && second && first !== second), accounts.join(','), JSON.stringify(counts), d.s.harness.clock.now());
}
function signOutBothDevices(d: Device): Transition[] {
  const w = d.w;
  return [
    via('Opens Profile', 'App: Profile', async () => {
      await d.tab(H.tabProfile);
      await d.see(H.profileEdit);
    }),
    via(
      'Opens account devices while signed in',
      'Profile: Account devices',
      async () => {
        await w.s.apply(openDevices, d.id);
        await probeDeviceState(d, 'open');
        let polls = 0;
        await w.s.until(async (s) => {
          if (++polls === 298) await probeDeviceState(d, 'last');
          return devicesShown(s, d.id);
        }, {
          pred: (n) => n === 2,
          maxMs: 15000,
        });
        expect(await currentDeviceMarked(d.s, d.id)).toBe(true);
      }
    ),
    via('Signs out everywhere', 'Profile: Signing out everywhere', async () => {
      await d.hit(H.navBack);
      await d.hit(H.accountSignOutEverywhere);
      await d.hit(H.accountSignOutEverywhereConfirm);
      await d.see(H.accountSignIn);
    }),
  ];
}

export async function everywhere(w: AppWorld): Promise<Path> {
  const d = await device(w);
  const peer = 'laptop';
  const signedOut = async () => {
    await d.guest();
    expect(await signedInAccountOf(d.s, d.id)).toBeFalsy();
    await w.s.until((s) => signedInAccountOf(s, peer), {
      pred: (x) => !x,
      maxMs: 30000,
    });
  };
  return {
    steps: [
      via('SignedIn', 'Identity: Account signed in', async () => {
        await w.s.apply(signInWithGoogle, d.id);
        await w.s.apply(signInWithGoogleAsAccount, peer, d.id);
        const a = await signedInAccountOf(d.s, d.id);
        expect(a).toBeTruthy();
        expect(await signedInAccountOf(d.s, peer)).toBe(a);
        await probeDeviceState(d, 'initial');
      }),
      ...signOutBothDevices(d),
      via(
        'SignedOut',
        ['Identity: Guest', 'Profile: Viewing the profile'],
        async () => {
          if (await d.ui.get(H.accountSignOutEverywhereDone).isVisible())
            await d.hit(H.accountSignOutEverywhereDone);
          await d.guest();
          await d.hit(H.navBack);
          await d.tab(H.tabProfile);
        }
      ),
    ],
    ends: {
      'Identity: Guest': signedOut,
      'Profile: Viewing the profile': async () => {
        await d.see(H.profileEdit);
        await d.guest();
      },
    },
  };
}
export async function sound(w: AppWorld): Promise<Path> {
  const account = await existing(w);
  let d = account.d;
  const off = async () => {
    await d.see(H.soundEffectsSwitch);
    expect(await soundShownInSettings(d.s, d.id)).toBe('false');
  };
  return {
    steps: [
      ...account.steps,
      via('Opens Settings', 'App: Settings', async () => {
        await w.s.apply(openSettings, d.id);
        await d.see(H.soundEffectsSwitch);
        expect(await soundShownInSettings(d.s, d.id)).toBe('true');
      }),
      via(
        'Changes the sound preference',
        'Settings: Settings home',
        async () => {
          await d.hit(H.soundEffectsSwitch);
          await off();
        }
      ),
      via('Closes the app', 'App: App closed', async () => {
        await d.s.runtime.restartActor(d.id);
        expect(d.s.actors.has(d.id)).toBe(false);
      }),
      via('Reopens the app', 'App: Spaces', async () => {
        d = await device(w, d.id);
        await d.tab(H.tabSpaces);
        await d.see(H.spaceStart);
      }),
      via('Opens Settings', 'App: Settings', async () => {
        await w.s.apply(openSettings, d.id);
        await off();
      }),
      via('Opens About', 'Settings: About', async () => {
        await w.s.apply(openAbout, d.id);
        await d.see(H.aboutVersion);
      }),
    ],
    ends: {
      'Identity: Account signed in': account.signed,
      'Settings: About': async () => {
        expect(await versionShownInAbout(d.s, d.id)).toContain(
          APP_VERSION_INSTALLED
        );
      },
    },
  };
}

function correctSpaceName(d: Device): Transition[] {
  return [
    via('Renames the space', 'Spaces: Editing a name', async () => {
      await d.hit(H.spaceSettings);
      await d.hit(H.spaceRename);
      await d.see(H.spaceRenameInput);
    }),
    via('Saves a refused space name', 'Spaces: Name refused', async () => {
      await fill(d, H.spaceRenameInput, 'free coins at spam.gg');
      await d.see(H.spaceRenameNotAllowed);
    }),
    via('Edits the space name again', 'Spaces: Editing a name', async () => {
      await fill(d, H.spaceRenameInput, 'Friday puzzles');
      await d.hidden(H.spaceRenameNotAllowed);
    }),
    via('Saves an allowed space name', 'Spaces: Hosting a space', async () => {
      await d.hit(H.spaceRenameConfirm);
      await d.hit(H.spaceMutationDismiss);
      await d.text(H.spaceSettingsName, 'Friday puzzles');
      await d.hit(H.spaceMembersClose);
      await d.see(H.spaceStop);
    }),
  ];
}

export async function host(w: AppWorld): Promise<Path> {
  const d = await device(w);
  let link = '';
  return {
    steps: [
      ...newSpace(d),
      via('Shares the space link', 'Spaces: Sharing a link', async () => {
        link = await w.journey.spaceLink();
        await d.hit(H.spaceMembersButton);
        await d.hit(H.spaceCopyLink);
        await d.text('toast', 'Link copied');
        expect(await w.journey.copiedSpaceLink()).toBe(link);
      }),
      via('Closes space sharing', 'Spaces: Hosting a space', async () => {
        await d.hit(H.spaceMembersClose);
        await d.see(H.spaceStop);
      }),
      ...correctSpaceName(d),
      via(
        'Chooses to stop the space',
        'Spaces: Confirming stopping',
        async () => {
          await d.hit(H.spaceStop);
          await d.see(H.spaceStopConfirm);
        }
      ),
      via(
        'Confirms stopping the space',
        'Spaces: Stopping a space',
        async () => {
          await d.hit(H.spaceStopConfirm);
          await d.hidden(H.spaceStopConfirm);
        }
      ),
      via('SpaceEnded', 'Spaces: Stopped space', async () => {
        await d.hit(H.spaceMutationDismiss);
        await d.see(H.spaceStopped);
      }),
      via('Returns to Spaces', 'Spaces: Lobby', async () => {
        await d.hit(H.spaceStoppedBack);
        await d.see(H.spaceStart);
      }),
    ],
    ends: {
      'Spaces: Lobby': async () => {
        expect(link).toBeTruthy();
        await d.hidden(H.spaceStop);
        await d.see(H.spaceStart);
      },
    },
  };
}
