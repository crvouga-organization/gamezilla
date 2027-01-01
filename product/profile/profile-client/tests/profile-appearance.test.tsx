import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import {
  choices,
  DINOSAUR_PRESETS,
} from '@platform/dinosaur-pet-client/catalog';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { AvatarEditorScreenView } from '@product/profile-client/avatar-editor-screen-view';
import { ProfileBioMetaView } from '@product/profile-client/profile-bio-meta-view';
import { ProfileEditScreenView } from '@product/profile-client/profile-edit-screen-view';
import { ProfileScreenView } from '@product/profile-client/profile-screen-view';
import { STORY_PROFILE_VIEW } from '@product/profile-client/profile-social-story.example';
import { STORY_IDENTITY } from '@product/profile-client/profile-story.example';
import { dinosaurHistory } from '@product/profile-client/use-avatar-editor';
import {
  DEFAULT_PROFILE_APPEARANCE,
  type ProfileAppearance,
  type ProfilePet,
} from '@product/profile-shared/profile-appearance';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

const router = {
  push: mock(() => undefined),
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 740 };
const CUSTOM = {
  showBadge: true,
  pet: { ...FIRST_PET, shared: true },
} as const;

function mount(view: () => JSX.Element) {
  renderWithI18n(() => (
    <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
      <TaskContext viewport={PHONE} destination={router} collection={PHONE}>
        <ModerationProvider rules={shippedModerationRules()}>
          {view()}
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

function editor(
  canShowBadge: boolean,
  canCustomizePet: boolean,
  initial: ProfileAppearance = DEFAULT_PROFILE_APPEARANCE
) {
  const [saved, setSaved] = createSignal(initial);
  const save = mock(async (change: UpdateProfileAppearanceInput) => {
    setSaved((prev) => ({ ...prev, ...change }));
  });
  mount(() => (
    <ProfileEditScreenView
      status="ready"
      identity={STORY_IDENTITY}
      preferences={{ saved: saved(), canShowBadge, canCustomizePet, save }}
      onRetry={() => Promise.resolve()}
      onNavigate={() => undefined}
    />
  ));
  return { saved, save };
}

function choose(key: string) {
  screen.getByTestId(key).click();
  flush();
}

function customize(part: string) {
  choose('pet-category');
  choose('pet-part-' + part);
}

function studio(editable: boolean, initial: ProfilePet = FIRST_PET) {
  const save = mock(async (): Promise<void> => {});
  const history = dinosaurHistory(() => initial);
  mount(() => (
    <AvatarEditorScreenView
      draft={history.draft()}
      status="ready"
      fromProfile
      editable={editable}
      canSave={editable && history.changed()}
      canReset={history.changed()}
      canUndo={history.canUndo()}
      canRedo={history.canRedo()}
      onUndo={history.undo}
      onRedo={history.redo}
      onReset={history.reset}
      confirmingDiscard={false}
      onBack={mock()}
      onConfirmDiscard={mock()}
      onKeepEditing={mock()}
      onDraftChange={history.update}
      onSave={save}
    />
  ));
  return { history, save };
}

test('the studio starts with just the current category and its illustrated choices before the optional tools', () => {
  const { history } = studio(true);
  const category = screen.getByTestId('pet-category');
  expect(category).toHaveAccessibleName('Customize Style · Classic');
  expect(category).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('pet-part-species')).toBeNull();
  expect(screen.getByRole('radio', { name: 'Classic' })).toBeChecked();
  const styles = screen.getByRole('radiogroup', { name: 'Style' });
  for (const id of ['pet-poses', 'pet-tools']) {
    const toggle = screen.getByTestId(id);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      styles.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  }
  choose('pet-category');
  expect(screen.getAllByRole('option')).toHaveLength(
    Object.keys(choices).length + 1
  );
  choose('pet-part-species');
  expect(category).toHaveAccessibleName('Customize Species · T. rex');
  expect(screen.queryByRole('radiogroup', { name: 'Style' })).toBeNull();
  expect(screen.getByRole('radio', { name: 'T. rex' })).toBeChecked();
  expect(history.changed()).toBe(false);
});

test('a guest can explore all the styles but cannot publish a look', async () => {
  const { history, save } = studio(false);
  const portrait = screen.getByTestId('pet-preview');
  expect(portrait).toHaveAccessibleDescription(/Tap to pet/);
  expect(portrait).toHaveAttribute('data-body', 'stone');
  choose('pet-style-soft');
  expect(history.draft().look.style).toBe('soft');
  choose('pet-preview');
  expect(portrait).toHaveAttribute('aria-pressed', 'true');
  choose('pet-style-bold');
  expect(portrait).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByTestId(Handles.profileAvatarSave)).toHaveTextContent(
    'Explore Supporter'
  );
  choose(Handles.profileAvatarSave);
  await waitFor(() =>
    expect(router.push).toHaveBeenCalledWith('/more/billing')
  );
  expect(screen.queryByTestId('profile-pet-name')).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

// regression: avatar-background-picker-never-shown
test('the studio exposes and applies each backdrop in the dinosaur catalog', () => {
  const { history } = studio(true);
  customize('backdrop');
  expect(choices.backdrop.length).toBeGreaterThan(1);
  for (const backdrop of choices.backdrop) {
    const option = 'pet-backdrop-' + backdrop;
    choose(option);
    expect(screen.getByTestId(option)).toBeChecked();
    expect(history.draft().look.backdrop).toBe(backdrop);
  }
});

// regression: saved-avatar-still-asks-to-discard
test('a committed look is clean before the query catches up and a new edit survives the refresh', () => {
  const [row, refresh] = createSignal<ProfilePet>(FIRST_PET);
  const history = dinosaurHistory(row);
  const submitted = { ...FIRST_PET, name: 'Mochi' };
  history.update(submitted);
  flush();
  expect(history.changed()).toBe(true);
  history.committed();
  flush();
  expect(history.changed()).toBe(false);
  expect(history.canUndo()).toBe(false);
  history.update({ ...submitted, name: 'Pebble' });
  refresh(submitted);
  flush();
  expect(history.changed()).toBe(true);
  expect(history.draft().name).toBe('Pebble');
});

test('every part can be changed independently and sharing a look requires an explicit choice', () => {
  const { history, save } = studio(true);
  const look = {
    style: 'soft',
    personality: 'bouncy',
    species: 'brontosaurus',
    body: 'berry',
    accent: 'sky',
    eyes: 'jade',
    markings: 'heartPatch',
    expression: 'wink',
    hat: 'party',
    neck: 'bow',
    toy: 'star',
    backdrop: 'night',
  } as const;
  for (const [key, value] of Object.entries(look)) {
    customize(key);
    choose('pet-' + key + '-' + value);
  }
  const name = screen.getByRole('textbox', { name: 'Dinosaur name' });
  fireEvent.input(name, { target: { value: 'Mochi' } });
  flush();
  expect(history.draft()).toEqual({ name: 'Mochi', look, shared: false });
  choose('profile-share-pet');
  expect(history.draft().shared).toBe(true);
  choose('pet-tools');
  choose('pet-undo');
  expect(history.draft().shared).toBe(false);
  choose('pet-redo');
  expect(history.draft().shared).toBe(true);
  choose('pet-reset');
  expect(history.draft()).toEqual(FIRST_PET);
  expect(save).not.toHaveBeenCalled();
});

test('undo followed by another edit drops the redo branch', () => {
  const { history } = studio(true);
  choose('pet-tools');
  choose('pet-next-look');
  choose('pet-next-look');
  choose('pet-undo');
  choose('pet-style-classic');
  expect(history.canRedo()).toBe(false);
  expect(history.draft().look.style).toBe('classic');
});

test('start over restores the original privacy choice and leaves the draft recoverable', () => {
  const { history } = studio(true);
  choose('pet-style-bold');
  choose('profile-share-pet');
  const draft = history.draft();
  choose('pet-tools');
  choose('pet-reset');
  expect(history.draft()).toEqual(FIRST_PET);
  choose('pet-undo');
  expect(history.draft()).toEqual(draft);
  choose('pet-redo');
  expect(screen.getByTestId('pet-reset')).toBeDisabled();
  expect(screen.getByTestId(Handles.profileAvatarSave)).toBeDisabled();
});

test('the save button follows the public avatar choice through undo and redo', () => {
  studio(true);
  choose('pet-style-soft');
  const save = screen.getByTestId(Handles.profileAvatarSave);
  expect(save).toHaveTextContent('Save privately');
  choose('profile-share-pet');
  expect(save).toHaveTextContent('Save as public avatar');
  choose('pet-tools');
  choose('pet-undo');
  expect(save).toHaveTextContent('Save privately');
  choose('pet-redo');
  expect(save).toHaveTextContent('Save as public avatar');
});

test('a pending save locks the exact draft and a failed save enables retry', async () => {
  const { save, history } = studio(true);
  const pending = Promise.withResolvers<void>();
  save.mockImplementationOnce(() => pending.promise);
  choose('pet-style-bold');
  customize('features');
  choose('pet-tools');
  choose(Handles.profileAvatarSave);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const controls = [
    screen.getByRole('textbox', { name: 'Dinosaur name' }),
    screen.getByTestId('profile-share-pet'),
    screen.getByTestId('pet-category'),
    screen.getByTestId('pet-shape-eyeSize'),
    screen.getByTestId('pet-undo'),
    screen.getByTestId('pet-next-look'),
    screen.getByTestId('pet-shuffle'),
    screen.getByTestId('pet-reset'),
  ];
  for (const control of controls) expect(control).toBeDisabled();
  pending.reject(new Error('offline'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Couldn’t save your dinosaur'
  );
  for (const control of controls) expect(control).toBeEnabled();
  expect(history.draft().look.style).toBe('bold');
  choose(Handles.profileAvatarSave);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
});

test('next preset advances from an already saved preset and follows undo', () => {
  const second = present(DINOSAUR_PRESETS[1], 'a second dinosaur preset');
  const { history } = studio(true, {
    ...FIRST_PET,
    look: present(DINOSAUR_PRESETS[0], 'the first dinosaur preset'),
  });
  choose('pet-tools');
  choose('pet-next-look');
  expect(history.draft().look).toEqual(second);
  expect(screen.getByTestId('pet-preview')).toHaveAccessibleName(
    'Pet Pip, Bold, Raptor, Ink, Fierce'
  );
  choose('pet-undo');
  expect(screen.getByTestId('pet-preview')).toHaveAccessibleName(
    'Pet Pip, Soft, Triceratops, Peach, Happy'
  );
  choose('pet-next-look');
  expect(history.draft().look).toEqual(second);
});

test('returning the last adjusted slider to center makes the draft clean again', () => {
  const { history } = studio(true);
  customize('features');
  const slider = screen.getByRole('slider', { name: 'Eye size' });
  fireEvent.input(slider, { target: { value: '3' } });
  flush();
  expect(history.draft().look.features?.eyeSize).toBe(3);
  expect(history.changed()).toBe(true);
  fireEvent.input(slider, { target: { value: '0' } });
  flush();
  expect(history.draft().look.features?.eyeSize).toBe(0);
  expect(history.changed()).toBe(false);
  expect(screen.getByTestId(Handles.profileAvatarSave)).toBeDisabled();
  choose('pet-tools');
  choose('pet-undo');
  expect(history.draft().look.features?.eyeSize).toBe(3);
});

test('canceling the permanent reset keeps both saved choices', async () => {
  const { saved, save } = editor(true, true, CUSTOM);
  choose('profile-remove-pet');
  expect(save).not.toHaveBeenCalled();
  const cancel = await screen.findByRole('button', { name: 'Keep dinosaur' });
  cancel.click();
  flush();
  expect(save).not.toHaveBeenCalled();
  expect(saved()).toEqual(CUSTOM);
});

async function confirmReset() {
  const confirm = await screen.findByRole('button', { name: 'Reset dinosaur' });
  confirm.click();
  flush();
}

test('a refused reset keeps the saved dinosaur and can be retried', async () => {
  const { saved, save } = editor(true, true, CUSTOM);
  save.mockRejectedValueOnce(new Error('refused'));
  choose('profile-remove-pet');
  await confirmReset();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Couldn’t save this change'
  );
  expect(saved()).toEqual(CUSTOM);
  choose('profile-remove-pet');
  await confirmReset();
  await waitFor(() => expect(saved().pet).toBeNull());
  expect(saved().showBadge).toBe(true);
});

// regression: edit-profile-moves-when-badge-and-theme-arrive
test('the dinosaur and badge settings load below the existing profile links', () => {
  const [known, setKnown] = createSignal(false);
  mount(() => (
    <ProfileEditScreenView
      status="ready"
      identity={STORY_IDENTITY}
      preferences={
        known()
          ? {
              saved: CUSTOM,
              canShowBadge: true,
              canCustomizePet: true,
              save: async () => undefined,
            }
          : undefined
      }
      onRetry={() => Promise.resolve()}
      onNavigate={() => undefined}
    />
  ));
  const links = screen.getAllByRole('link');
  const controls = ['profile-remove-pet', 'profile-show-badge'];
  for (const id of controls) expect(screen.queryByTestId(id)).toBeNull();
  setKnown(true);
  flush();
  for (const link of links) {
    expect(link.isConnected).toBe(true);
    for (const id of controls)
      expect(
        link.compareDocumentPosition(screen.getByTestId(id)) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
  }
});

test('the badge starts off and enabling it never applies a draft', async () => {
  const { save, saved } = editor(true, true);
  const badge = screen.getByRole('switch', {
    name: `Show my ${OFFER_NAME} badge`,
  });
  expect(badge).not.toBeChecked();
  badge.click();
  await waitFor(() => expect(badge).toBeChecked());
  expect(save).toHaveBeenCalledWith({ showBadge: true });
  expect(saved().pet).toBeNull();
});

test('after expiry either saved choice can be removed independently', async () => {
  const { saved, save } = editor(false, false, CUSTOM);
  expect(screen.queryByTestId('profile-save-pet')).toBeNull();
  screen.getByTestId('profile-show-badge').click();
  await waitFor(() =>
    expect(screen.queryByTestId('profile-show-badge')).toBeNull()
  );
  expect(saved()).toEqual({ ...CUSTOM, showBadge: false });
  const reset = screen.getByRole('button', {
    name: 'Reset to the default dinosaur',
  });
  await waitFor(() => expect(reset).toBeEnabled());
  reset.click();
  await confirmReset();
  await waitFor(() => expect(saved()).toEqual(DEFAULT_PROFILE_APPEARANCE));
  expect(save).toHaveBeenCalledTimes(2);
});

test('a viewer loses both cosmetics when profile visibility changes', () => {
  const [allowed, setAllowed] = createSignal(true);
  mount(() => (
    <ProfileBioMetaView
      view={{ ...STORY_PROFILE_VIEW, ...CUSTOM, canViewProfile: allowed() }}
    />
  ));
  const pet = screen.getByTestId('profile-pet');
  expect(pet).toBeVisible();
  expect(pet).toHaveAccessibleName('Pet Pip');
  expect(pet).toHaveAccessibleDescription(/Tap to pet/);
  expect(pet).not.toHaveTextContent('Tap to pet');
  expect(screen.getByText(OFFER_NAME)).toBeVisible();
  setAllowed(false);
  flush();
  expect(screen.queryByText(OFFER_NAME)).toBeNull();
  expect(screen.queryByTestId('profile-pet')).toBeNull();
});

test('the owner sees their dinosaur and a single badge on their profile header', () => {
  mount(() => (
    <ProfileScreenView
      status="ready"
      identity={STORY_IDENTITY}
      preferences={CUSTOM}
      profileView={{ ...STORY_PROFILE_VIEW, ...CUSTOM }}
      standInName={null}
      usernameChange={null}
      tabsContent="Activity"
      onRetry={() => Promise.resolve()}
      onChangeAvatar={() => undefined}
      onEditProfile={() => undefined}
      onOpenSettings={() => undefined}
    />
  ));
  const header = screen.getByTestId('profile-appearance');
  expect(header).toHaveTextContent('@avery');
  expect(header).toHaveTextContent('Pip');
  expect(header.contains(screen.getByText(OFFER_NAME))).toBe(true);
});
