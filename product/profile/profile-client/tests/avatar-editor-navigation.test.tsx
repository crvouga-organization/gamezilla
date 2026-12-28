import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AvatarEditorScreenView } from '@product/profile-client/avatar-editor-screen-view';
import { prefetchAvatarStyles } from '@product/profile-client/avatar-style';
import { useAvatarEditorNavigation } from '@product/profile-client/use-leave-profile-editor';
import { createDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);
beforeAll(prefetchAvatarStyles);

function mount(
  options: {
    width?: number;
    fromProfile?: boolean;
    canGoBack?: boolean;
    dirty?: boolean;
    loading?: boolean;
  } = {}
) {
  const { clock, timers } = STILL_CLOCK;
  const router = {
    push: mock(),
    replace: mock(),
    back: mock(),
    canGoBack: () => options.canGoBack === true,
  };
  function Editor() {
    const leave = useAvatarEditorNavigation(
      () => options.dirty === true,
      () => options.fromProfile === true
    );
    return (
      <AvatarEditorScreenView
        fromProfile={options.fromProfile}
        status={options.loading ? 'loading' : 'ready'}
        draft={createDefaultAvatarConfig('dove')}
        seedFallback="dove"
        canSave={options.dirty === true}
        confirmingDiscard={leave.confirming()}
        onDraftChange={mock()}
        onRandomizeSeed={mock()}
        onCopySeed={mock()}
        onBack={leave.onBack}
        onConfirmDiscard={leave.onConfirmDiscard}
        onKeepEditing={leave.onKeepEditing}
        onSave={async () => undefined}
      />
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        viewport={{ width: options.width ?? 1440, height: 900 }}
        destination={router}
      >
        <Editor />
      </TaskContext>
    </ClockProvider>
  ));
  return router;
}

function press(target: HTMLElement) {
  fireEvent.click(target);
  flush();
}

test('the Avatar trail includes Edit profile and each ancestor leads to its own screen', () => {
  const router = mount({ canGoBack: true });
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Profile',
    'Edit profile',
  ]);
  expect(screen.getByRole('heading', { name: 'Avatar' }).isConnected).toBe(
    true
  );
  press(screen.getByRole('link', { name: 'Profile' }));
  expect(router.replace).toHaveBeenCalledWith('/profile');
  expect(router.back).not.toHaveBeenCalled();
  press(screen.getByRole('link', { name: 'Edit profile' }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('the Profile shortcut keeps its direct trail and returns to Profile', () => {
  const router = mount({ fromProfile: true, canGoBack: true });
  expect(screen.queryByRole('link', { name: 'Edit profile' })).toBeNull();
  press(screen.getByRole('link', { name: 'Profile' }));
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

test('a direct address can return to Edit profile while the avatar is loading', () => {
  const router = mount({ loading: true });
  press(screen.getByRole('link', { name: 'Edit profile' }));
  expect(router.replace).toHaveBeenCalledWith('/profile/edit');
});

test('keeping the draft forgets the first destination and discarding follows the selected ancestor', () => {
  const router = mount({ canGoBack: true, dirty: true });
  press(screen.getByRole('link', { name: 'Edit profile' }));
  press(screen.getByTestId(Handles.profileAvatarDiscardKeep));
  expect(router.back).not.toHaveBeenCalled();
  press(screen.getByRole('link', { name: 'Profile' }));
  expect(router.replace).not.toHaveBeenCalled();
  press(screen.getByTestId(Handles.profileAvatarDiscardConfirm));
  expect(router.replace.mock.calls).toEqual([['/profile']]);
  expect(router.back).not.toHaveBeenCalled();
});

for (const fromProfile of [false, true]) {
  const parent = fromProfile ? '/profile' : '/profile/edit';
  test(`phone Back and Cancel protect a draft and fall back to ${parent}`, () => {
    const router = mount({ width: 390, dirty: true, fromProfile });
    press(screen.getByTestId(Handles.navBack));
    press(screen.getByTestId(Handles.profileAvatarDiscardKeep));
    press(screen.getByTestId(Handles.profileAvatarCancel));
    expect(router.replace).not.toHaveBeenCalled();
    press(screen.getByTestId(Handles.profileAvatarDiscardConfirm));
    expect(router.replace.mock.calls).toEqual([[parent]]);
  });
}
