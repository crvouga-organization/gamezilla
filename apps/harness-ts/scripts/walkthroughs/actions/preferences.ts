import { chooseGlobalMenuItem } from '@libs/harness-ts/driver-gestures';
import { openTab } from '@libs/runtime-harness-ts/journey-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { journey, socialRoutes } from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import { accounts, open, search } from './people';

export async function settings(d: Director) {
  await open(d);
  const p = d.actor('A');
  await d.step(
    ['settings', 'Settings', 'A'],
    'Open device settings',
    'Preferences and feedback are available to guests',
    async () => {
      await chooseGlobalMenuItem(p.ui, H.globalMenuSettings, 12000);
      await p.see(H.settingsReportBug);
      await p.see(H.settingsWorkOfflineSwitch);
    }
  );
  return p;
}
async function offline(d: Director) {
  const a = await settings(d);
  await d.step(
    ['disconnect', 'Network', 'A'],
    'Choose Work offline',
    'The app shows a deliberate offline choice separately from lost connectivity',
    async () => {
      await a.hit(H.settingsWorkOfflineSwitch);
      await a.see(H.statusWorkOffline);
      await a.verify('Sync paused by choice', async () => {
        await expect(a.loc(H.statusConnectionMissing)).toHaveAttribute(
          'title',
          'Sync paused by you'
        );
        return 'Paused';
      });
    }
  );
  await d.step(
    ['reload', 'Network', 'A'],
    'Reload settings',
    'The offline choice persists',
    async () => {
      await a.page.reload();
      await a.see(H.statusWorkOffline);
      await a.see(H.settingsWorkOfflineSwitch);
    }
  );
  await d.step(
    ['palette', 'Commands', 'A'],
    'Find Work online with the keyboard',
    'The command palette offers to reconnect',
    async () => {
      await a.ui.get(H.statusCurrentUser).key('commandPalette');
      await a.ui.get(H.commandPaletteInput).input('Work online');
      await a.see(H.commandPalette, 'Work online');
    }
  );
  await d.step(
    ['reconnect', 'Commands', 'A'],
    'Apply Work online',
    'The palette closes and the offline banner clears',
    async () => {
      await a.ui.get(H.commandPaletteInput).key('enter');
      await a.absent(H.commandPalette);
      await a.absent(H.statusWorkOffline);
      await a.see(H.settingsWorkOfflineSwitch);
    }
  );
}
async function volume(d: Director) {
  const a = await settings(d);
  await d.step(
    ['volume', 'Audio', 'A'],
    'Lower the volume with the keyboard',
    'The setting reads 40 percent',
    async () => {
      await lowerVolume(a);
    }
  );
  await d.step(
    ['mute', 'Audio', 'A'],
    'Turn sounds off',
    'Volume is hidden while sounds are off',
    async () => {
      await a.hit(H.soundEffectsSwitch);
      await a.absent(H.settingsVolumeControl);
      await a.see(H.soundEffectsSwitch);
    }
  );
  await d.step(
    ['restore', 'Audio', 'A'],
    'Enable sound and reload',
    'The previous volume is restored after reopening',
    async () => {
      await a.hit(H.soundEffectsSwitch);
      await a.see(H.settingsVolume, '40%');
      await a.page.reload();
      await a.see(H.settingsVolume, '40%');
    }
  );
}
async function feedback(d: Director) {
  const a = await settings(d);
  const description = 'The menu closes before I finish choosing a game.';
  await d.step(
    ['report', 'Feedback', 'A'],
    'Open the feedback form',
    'A new draft can include a description and files',
    async () => {
      await a.hit(H.settingsReportBug);
      await a.see('bug-report-description');
      await a.see('bug-report-add-files');
    }
  );
  await d.step(
    ['draft', 'Feedback', 'A'],
    'Write a local draft and attach a note',
    'The file is listed on the draft',
    async () => {
      await a.ui.get('bug-report-description').input(description);
      await a.loc('bug-report-files').setInputFiles({
        name: 'steps.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Open the game menu and select a puzzle.'),
      });
      await a.see('bug-report-attachment', 'steps.txt');
      await a.see('bug-report-send');
    }
  );
  await closeDraft(d, description);
}
async function closeDraft(d: Director, description: string) {
  const a = d.actor('A');
  await d.step(
    ['remove-file', 'Feedback', 'A'],
    'Remove the attachment and choose Discard',
    'Discard asks for confirmation before removing the written feedback',
    async () => {
      await a.hit('bug-report-remove-attachment');
      await a.absent('bug-report-attachment');
      await a.hit('bug-report-discard');
      await a.see('bug-report-discard-keep');
      await a.see('bug-report-discard-confirm');
    }
  );
  await d.step(
    ['keep', 'Feedback', 'A'],
    'Keep editing',
    'The original description is preserved',
    async () => {
      await a.hit('bug-report-discard-keep');
      await a.verify('Draft retained', async () => {
        await expect(
          a.loc('bug-report').locator('textarea').first()
        ).toHaveValue(description);
        return description;
      });
    }
  );
  await d.step(
    ['discard', 'Feedback', 'A'],
    'Discard without sending',
    'The draft closes and settings remain open',
    async () => {
      await a.hit('bug-report-discard', 'bug-report-discard-confirm');
      await a.absent('bug-report');
      await a.see(H.settingsReportBug);
    }
  );
}
async function askOffline(d: Director) {
  await accounts(d);
  const a = d.actor('A'),
    b = d.actor('B');
  const card = H.notificationsFriendRequestCard(a.handle);
  await d.step(
    ['person', 'Discovery', 'AB'],
    'Open Basil’s profile and check his inbox',
    'Alice can send a request and Basil has none from Alice',
    async () => {
      await search(a, b.handle);
      await a.hit(H.searchUserResultOpen(b.handle));
      await a.see(H.friendUserUsername, b.handle);
      await a.see(H.friendAdd(b.handle));
      await openTab(b.ui, H.tabNotifications);
      await b.see(H.notificationsFilterAll);
      await b.absent(card);
    }
  );
  await d.step(
    ['offline', 'Network', 'A'],
    'Disconnect Alice’s browser',
    'Basil stays online and Alice can still access the cached profile',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(H.friendUserUsername, b.handle);
      await b.absent(H.statusConnectionMissing);
    }
  );
  await deliver(d);
}
async function deliver(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B'),
    card = H.notificationsFriendRequestCard(a.handle);
  await d.step(
    ['ask', 'Friends', 'A'],
    'Ask to be friends offline',
    'The request can be cancelled locally. Basil has no notification yet.',
    async () => {
      await a.hit(H.friendAdd(b.handle));
      await a.see(H.friendCancel(b.handle));
      await a.see(H.friendRequestPending);
      await b.absent(card);
    }
  );
  await d.step(
    ['online', 'Delivery', 'A'],
    'Reconnect Alice',
    'Basil receives the pending request once',
    async () => {
      await a.page.context().setOffline(false);
      await b.see(card);
      await a.absent(H.statusConnectionMissing);
      await a.absent(H.friendRequestPending);
      await a.see(H.friendCancel(b.handle));
    }
  );
  await d.step(
    ['accept', 'Delivery', 'B'],
    'Accept from Basil’s inbox',
    'The friendship reaches the original profile',
    async () => {
      await b.hit(card, H.notificationsFriendRequestAccept(a.handle));
      await a.see(H.friendStatusFriends(b.handle));
      await b.absent(H.notificationsFriendRequestAccept(a.handle));
    }
  );
}
async function rename(d: Director) {
  await accounts(d);
  const a = d.actor('A'),
    b = d.actor('B');
  const name = 'alice_club';
  await d.step(
    ['before', 'Profiles', 'B'],
    'Find Alice’s public name',
    'Basil can find her original handle',
    async () => {
      await search(b, a.handle);
      await b.hit(H.searchUserResultOpen(a.handle));
      await b.see(H.friendUserUsername, a.handle);
    }
  );
  await d.step(
    ['rename', 'Profiles', 'A'],
    'Change Alice’s name offline',
    'The edit stays local until the network returns',
    async () => {
      await a.hit(H.profileEdit, H.profileEditUsername);
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.ui.get(H.profileUsernameInput).input(name);
      await a.hit(H.profileUsernameSave);
      await a.verify('Username change queued for delivery', async () => {
        const message = a
          .loc(H.profileUsernamePending)
          .filter({ visible: true })
          .filter({ hasText: 'will be shared when the connection returns' })
          .first();
        await expect(message).toBeVisible();
        return await message.innerText();
      });
      await b.see(H.friendUserUsername, a.handle);
    }
  );
  await shareName(d, name);
}
async function shareName(d: Director, name: string) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['profile', 'Profiles', 'A'],
    'Inspect the local profile',
    'The two devices see different names while offline',
    async () => {
      await a.hit(H.profileUsernameCancel);
      await openTab(a.ui, H.tabProfile);
      await a.see(H.profileDisplayUsername, name);
      await b.see(H.friendUserUsername, a.handle);
    }
  );
  await d.step(
    ['sync', 'Profiles', 'AB'],
    'Reconnect and search again',
    'Alice’s new handle is discoverable from a separate account',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await expect(
        a.loc(H.profileUsernamePending).filter({ visible: true })
      ).toHaveCount(0);
      await a.see(H.profileDisplayUsername, name);
      await b.hit(H.navBack);
      await b.see(H.tabSearch);
      await search(b, name);
      await b.hit(H.searchUserResultOpen(name));
      await b.see(H.friendUserUsername, name);
    }
  );
}
type Details = Pick<
  Plan['spec'],
  'id' | 'title' | 'description' | 'states' | 'sources'
>;
function device(details: Details, perform: Plan['perform']): Plan {
  return {
    spec: journey({
      ...details,
      roles: ['Guest'],
      features: ['settings', details.id],
      routes: ['/', '/more'],
    }),
    perform,
  };
}
export const preferences: Plan[] = [
  device(
    {
      id: 'work-offline',
      title: 'Choose to work offline',
      description:
        'Disconnect in settings, reload and use the command palette to return online.',
      states: ['offline', 'reloaded', 'command palette', 'online'],
      sources: ['runtime/voluntary-offline', 'runtime/settings'],
    },
    offline
  ),
  device(
    {
      id: 'volume',
      title: 'Remember the sound level',
      description:
        'Adjust sound by keyboard, mute, restore and check the saved volume after a reload.',
      states: ['volume', 'muted', 'restored'],
      sources: ['runtime/sound-volume', 'runtime/settings'],
    },
    volume
  ),
  device(
    {
      id: 'feedback',
      title: 'Draft a bug report',
      description:
        'Attach a file, remove it, keep editing and discard the report without sending.',
      states: ['draft', 'attached', 'removed', 'confirmation', 'discarded'],
      sources: [
        'feedback/opening-a-bug-report',
        'feedback/reporting-a-bug',
        'feedback/attachments',
      ],
    },
    feedback
  ),
  {
    spec: journey({
      id: 'offline-request',
      title: 'Ask to be friends while offline',
      description:
        'Keep a request on Alice’s device until her connection returns and accept it from Basil’s inbox.',
      features: ['social', 'auth', 'presence'],
      roles: ['Sender', 'Recipient'],
      routes: socialRoutes,
      states: ['cached profile', 'offline', 'pending', 'delivered', 'friends'],
      sources: [
        'friends/offline-friend-request',
        'friends/friend-profile',
        'friends/friend-request-accept',
      ],
    }),
    perform: askOffline,
  },
  {
    spec: journey({
      id: 'offline-name',
      title: 'Rename a profile offline',
      description:
        'Compare an unpublished local name with the public profile and find the new name after reconnecting.',
      features: ['account', 'social', 'auth'],
      roles: ['Profile owner', 'Visitor'],
      routes: socialRoutes,
      states: ['public', 'offline', 'pending', 'published', 'found'],
      sources: [
        'profile/offline-username',
        'profile/profile-edit',
        'profile/finding-a-person',
      ],
    }),
    perform: rename,
  },
];

async function lowerVolume(a: Player) {
  const slider = a.loc(H.settingsVolumeControl);
  await slider.press('Home');
  for (let i = 0; i < 8; i++) await slider.press('ArrowRight');
  await a.see(H.settingsVolume, '40%');
}
function resize(device: Plan['spec']['device']): Plan {
  const desktop = device === 'desktop';
  return {
    spec: journey({
      id: 'resize-' + device,
      title: desktop
        ? 'Narrow a desktop window'
        : device === 'tablet'
          ? 'Rotate a tablet'
          : 'Rotate a phone',
      description:
        'Change a preference, resize the screen and confirm the same controls and setting remain available.',
      features: ['settings', 'navigation'],
      roles: ['Guest'],
      routes: ['/', '/more'],
      states: [
        'settings',
        'adjusted',
        desktop ? 'narrow' : 'landscape',
        'restored',
      ],
      sources: ['runtime/device-layouts', 'runtime/settings'],
      device,
      theme: device === 'mobile' ? 'dark' : 'light',
    }),
    async perform(d) {
      const a = await settings(d);
      const original = a.page.viewportSize();
      if (!original) throw Error('No initial device dimensions');
      const before = a.page.url();
      const resized = desktop
        ? { width: 540, height: original.height }
        : { width: original.height, height: original.width };
      await d.step(
        ['set', 'Window', 'A'],
        'Lower the volume',
        'The setting reads 40 percent',
        () =>
          new Promise<void>((resolve) => {
            resolve(lowerVolume(a));
          })
      );
      for (const [step, size] of [
        ['change', resized],
        ['restore', original],
      ] as const) {
        await d.step(
          [step, 'Window', 'A'],
          `${`Resize to ${size.width}` + ' × '}${size.height}`,
          'The same page keeps the volume and controls',
          async () => {
            await a.page.setViewportSize(size);
            await verifyLayout(a, before);
          }
        );
      }
    },
  };
}
preferences.push(resize('desktop'), resize('mobile'), resize('tablet'));

async function verifyLayout(a: Player, before: string) {
  await a.see(H.settingsVolume, '40%');
  await a.see(H.settingsWorkOfflineSwitch);
  await a.see(H.settingsReportBug);
  await a.verify('Same page and usable slider', async () => {
    expect(a.page.url()).toBe(before);
    const slider = a.loc(H.settingsVolumeControl);
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toBeInViewport({ ratio: 0.95 });
    await expect(slider).toBeEnabled();
    return 'Volume control fits in the viewport';
  });
}
