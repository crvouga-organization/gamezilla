import { validation } from '@platform/assert-shared/singleton';
import { dismissDialogOutcome } from '@platform/ui-testing-shared/dismiss-dialog-outcome';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import {
  atTabShell,
  expectVisible,
  JOURNEY_WAIT_MS,
  openTab,
  tap,
} from './journey-gestures';

export async function signOut(ui: Driver): Promise<void> {
  await atTabShell(ui);
  await openTab(ui, Handles.tabProfile);
  await expectVisible(ui, Handles.profileDisplayUsername);
  const previousName = (
    await ui.get(Handles.profileDisplayUsername).text()
  )?.trim();
  validation.ok(
    !!previousName,
    'the account has no displayed name before sign-out'
  );
  await openGlobalMenu(ui, Handles.globalMenuAccount, JOURNEY_WAIT_MS);
  await tap(ui, Handles.globalMenuAccount);
  await tap(ui, Handles.accountSignOut);
  await tap(ui, Handles.authSignOutConfirm);
  await expectVisible(ui, Handles.accountSignIn);
  await dismissDialogOutcome(
    ui,
    Handles.authSignOutModal,
    Handles.authSignOutDone,
    { timeoutMs: JOURNEY_WAIT_MS }
  );
  await expectVisible(ui, Handles.statusCurrentUser);
  const accountControl = await ui.get(Handles.statusCurrentUser).text();
  validation.ok(
    accountControl !== null && !accountControl.includes(previousName),
    'sign-out still shows the previous account name in the shell'
  );
}

export async function expectSignInOffered(ui: Driver): Promise<void> {
  await expectVisible(ui, Handles.accountSignIn);
}

export function tryDinosaur(): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await openTab(ui, Handles.tabProfile);
    await tap(ui, Handles.profileEdit);
    await tap(ui, Handles.profileEditAvatar);
    await tap(ui, 'pet-tools');
    await tap(ui, 'pet-next-look');
    await tap(ui, Handles.profileAvatarCancel);
    await tap(ui, Handles.profileAvatarDiscardConfirm);
  };
}
export function expectDefaultDinosaur(): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await tap(ui, Handles.profileEditAvatar);
    await ui.get('pet-preview').expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
    if ((await ui.get('pet-preview').attribute('data-body')) !== 'stone')
      throw new Error('Expected the neutral dinosaur');
  };
}

export function searchPeople(query: string): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await openTab(ui, Handles.tabSearch);
    const input = ui.get(Handles.searchInput);
    await input.expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
    await input.clear();
    await input.input(query);
  };
}

export async function expectNoSearchResults(ui: Driver): Promise<void> {
  await expectVisible(ui, Handles.searchEmpty);
  await ui
    .get(Handles.searchLoading)
    .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
}
