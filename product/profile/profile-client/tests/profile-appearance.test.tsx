import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { ProfileBioMetaView } from '@product/profile-client/profile-bio-meta-view';
import { ProfileEditScreenView } from '@product/profile-client/profile-edit-screen-view';
import { ProfileScreenView } from '@product/profile-client/profile-screen-view';
import { STORY_PROFILE_VIEW } from '@product/profile-client/profile-social-story.example';
import { STORY_IDENTITY } from '@product/profile-client/profile-story.example';
import {
  DEFAULT_PROFILE_APPEARANCE,
  type ProfileAppearance,
} from '@product/profile-shared/profile-appearance';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 740 };
const CUSTOM = { showBadge: true, profileTheme: 'twilight' } as const;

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
  canApplyTheme: boolean,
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
      preferences={{ saved: saved(), canShowBadge, canApplyTheme, save }}
      onRetry={() => Promise.resolve()}
      onNavigate={() => undefined}
    />
  ));
  return { saved, save };
}

function previewTheme(theme: string) {
  screen.getByTestId(`profile-preview-${theme}`).click();
  flush();
  expect(screen.getByTestId('profile-theme-preview')).toHaveAttribute(
    'data-theme-banner',
    theme
  );
}

// regression: edit-profile-moves-when-badge-and-theme-arrive
test('badge and theme arrive below everything that is already on the screen', () => {
  const [isKnown, setKnown] = createSignal(false);
  mount(() => (
    <ProfileEditScreenView
      status="ready"
      identity={STORY_IDENTITY}
      preferences={
        isKnown()
          ? {
              saved: DEFAULT_PROFILE_APPEARANCE,
              canShowBadge: false,
              canApplyTheme: false,
              save: async () => undefined,
            }
          : undefined
      }
      onRetry={() => Promise.resolve()}
      onNavigate={() => undefined}
    />
  ));
  const shown = screen.getAllByRole('link');
  expect(screen.queryByTestId('profile-theme-preview')).toBeNull();
  setKnown(true);
  flush();
  const late = screen.getByTestId('profile-theme-preview');
  for (const row of shown)
    expect(
      row.compareDocumentPosition(late) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
});

test('anyone can preview every preset and the badge without applying either', () => {
  const { save } = editor(false, false);
  for (const theme of ['twilight', 'aurora', 'default']) previewTheme(theme);
  expect(screen.getByText(OFFER_NAME)).toBeVisible();
  expect(screen.queryByTestId('profile-apply-theme')).toBeNull();
  expect(screen.queryByTestId('profile-show-badge')).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

test('a member keeps one theme action while previewing, applying and restoring', async () => {
  const { saved, save } = editor(false, true);
  const apply = screen.getByRole('button', { name: 'Apply theme' });
  expect(apply).toBeDisabled();
  previewTheme('aurora');
  expect(apply).toBeEnabled();
  expect(save).not.toHaveBeenCalled();
  apply.click();
  const restore = await screen.findByRole('button', {
    name: 'Restore default theme',
  });
  await waitFor(() => expect(restore).toBeEnabled());
  expect(saved().profileTheme).toBe('aurora');
  expect(screen.queryByTestId('profile-apply-theme')).toBeNull();
  previewTheme('twilight');
  expect(screen.queryByTestId('profile-restore-theme')).toBeNull();
  expect(screen.getByTestId('profile-apply-theme')).toBeEnabled();
  previewTheme('default');
  screen.getByTestId('profile-restore-theme').click();
  await waitFor(() => expect(saved().profileTheme).toBe('default'));
  expect(screen.getByTestId('profile-apply-theme')).toBeDisabled();
  expect(save).toHaveBeenCalledTimes(2);
});

test('a theme-only grant can apply a preview and a failed save keeps the preview for retry', async () => {
  const { saved, save } = editor(false, true);
  save.mockRejectedValueOnce(new Error('refused'));
  previewTheme('aurora');
  expect(save).not.toHaveBeenCalled();
  expect(screen.queryByTestId('profile-show-badge')).toBeNull();
  screen.getByRole('button', { name: 'Apply theme' }).click();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Couldn’t save this change'
  );
  expect(saved()).toEqual(DEFAULT_PROFILE_APPEARANCE);
  screen.getByRole('button', { name: 'Apply theme' }).click();
  await waitFor(() => expect(saved().profileTheme).toBe('aurora'));
  expect(save).toHaveBeenLastCalledWith({ profileTheme: 'aurora' });
});

test('the badge starts off and enabling it never applies a previewed theme', async () => {
  const { save, saved } = editor(true, true);
  previewTheme('twilight');
  const badge = screen.getByRole('switch', {
    name: `Show my ${OFFER_NAME} badge`,
  });
  expect(badge).not.toBeChecked();
  badge.click();
  await waitFor(() => expect(badge).toBeChecked());
  expect(save).toHaveBeenCalledWith({ showBadge: true });
  expect(saved().profileTheme).toBe('default');
});

test('after expiry either saved choice can be removed independently', async () => {
  const { saved, save } = editor(false, false, CUSTOM);
  expect(screen.getByTestId('profile-theme-preview')).toHaveAttribute(
    'data-theme-banner',
    'default'
  );
  screen.getByTestId('profile-show-badge').click();
  await waitFor(() =>
    expect(screen.queryByTestId('profile-show-badge')).toBeNull()
  );
  expect(saved()).toEqual({ ...CUSTOM, showBadge: false });
  const reset = screen.getByRole('button', { name: 'Restore default theme' });
  await waitFor(() => expect(reset).toBeEnabled());
  reset.click();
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
  expect(screen.getByTestId('profile-appearance')).toHaveAttribute(
    'data-theme-banner',
    'twilight'
  );
  expect(screen.getByText(OFFER_NAME)).toBeVisible();
  setAllowed(false);
  flush();
  expect(screen.queryByText(OFFER_NAME)).toBeNull();
  expect(screen.getByTestId('profile-appearance')).toHaveAttribute(
    'data-theme-banner',
    'default'
  );
});

test('the owner sees the theme and a single badge on their profile header', () => {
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
  expect(header).toHaveAttribute('data-theme-banner', 'twilight');
  expect(header.contains(screen.getByText(OFFER_NAME))).toBe(true);
});
