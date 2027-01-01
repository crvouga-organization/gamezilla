import { stepsFor } from '@platform/gherkin-shared/registry';
import { Handles } from '@product/test-ids-shared/handles';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import type { JourneyWorld } from './journey-types';
import { expectInSpace, joinFromLink } from './space-gestures';

const { When, Then } = stepsFor<JourneyWorld>();
const tab = (section: 'general' | 'people'): string =>
  `${Handles.spaceManagementTabs}-${section}`;

function copySpaceLink(w: JourneyWorld, source: 'people' | 'settings') {
  return w.journey.act('showPeopleSharing', async (ui) => {
    await tap(ui, Handles.spaceInviteFriends);
    if (source === 'settings') await expectVisible(ui, Handles.searchDenied);
    await tap(ui, Handles.spaceCopyLink);
    await ui.get('toast').expect.text('Link copied', {
      timeoutMs: JOURNEY_WAIT_MS,
      exact: false,
    });
    await tap(ui, Handles.spaceShareClose);
  });
}

When(
  'Alice shares the space link from the list of people in her space',
  async (w) => {
    await w.journey.act('showPeople', async (ui) => {
      await tap(ui, Handles.spaceMembersButton);
      await expectVisible(ui, Handles.spaceMembersClose);
      await expectVisible(ui, Handles.spaceInviteFriends);
    });
    const space = await w.journey.spaceLink();
    await copySpaceLink(w, 'people');
    if ((await w.journey.copiedSpaceLink()) !== space)
      throw new Error('Alice copied a different space');
  }
);

Then('a guest can join Alice’s game space with the copied link', async (w) => {
  await w.journey.openGuest(await w.journey.copiedSpaceLink());
  await w.journey.actAsGuest('join the shared space', joinFromLink);
  await w.journey.actAsGuest('see the shared space', expectInSpace);
});

When('Alice opens her space settings', (w) =>
  w.journey.act('showSpaceSettings', async (ui) => {
    await tap(ui, Handles.spaceMembersClose);
    await tap(ui, Handles.spaceSettings);
    await expectVisible(ui, Handles.spaceRename);
  })
);

Then(
  'Alice removes the guest, shares the link again and renames the space to Quoridor club',
  async (w) => {
    const guest = await w.journey.guestMember();
    const space = await w.journey.spaceLink();
    await w.journey.act('manageSpace', async (ui) => {
      await tap(ui, tab('people'));
      await expectVisible(ui, Handles.spaceMembersClose);
      await expectVisible(ui, Handles.spaceInviteFriends);
      const remove = Handles.spaceRemovePerson(guest);
      await tap(ui, remove);
      await tap(ui, Handles.spaceRemoveConfirm);
      await expectVisible(ui, Handles.spaceRemoveSuccess);
      await tap(ui, Handles.spaceMutationDismiss);
      await ui.get(remove).expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
    });
    await copySpaceLink(w, 'settings');
    await w.journey.act('renameSpace', async (ui) => {
      await tap(ui, tab('general'));
      await tap(ui, Handles.spaceRename);
      await expectVisible(ui, Handles.spaceRenameInput);
      const input = ui.get(Handles.spaceRenameInput);
      await input.clear();
      await input.input('Quoridor club');
      await tap(ui, Handles.spaceRenameConfirm);
      await tap(ui, Handles.spaceMutationDismiss);
      await ui
        .get(Handles.spaceSettingsName)
        .expect.text('Quoridor club', { timeoutMs: JOURNEY_WAIT_MS });
    });
    if ((await w.journey.copiedSpaceLink()) !== space)
      throw new Error('Settings copied a different space');
  }
);

When('Alice returns from settings to her board', (w) =>
  w.journey.act('closeSpaceSettings', (ui) =>
    tap(ui, Handles.spaceMembersClose)
  )
);
