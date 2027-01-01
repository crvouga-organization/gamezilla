import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ProfileAppearanceEditor } from '@product/profile-client/profile-appearance-editor';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

function mountBadge() {
  const [access, setAccess] = createSignal(false);
  const [saved, setSaved] = createSignal({ showBadge: true, pet: null });
  const save = mock(async (change: UpdateProfileAppearanceInput) => {
    if ('showBadge' in change)
      setSaved({ showBadge: change.showBadge, pet: null });
  });
  const phone = { width: 320, height: 568 };
  renderWithI18n(() => (
    <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
      <TaskContext viewport={phone} collection={phone}>
        <ProfileAppearanceEditor
          settings={{
            saved: saved(),
            canShowBadge: access(),
            canCustomizePet: false,
            save,
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { setAccess, saved, save };
}

test('badge access changes the public effect without writing a preference', () => {
  const { setAccess, save } = mountBadge();
  expect(screen.queryByRole('switch')).toBeNull();
  const clear = screen.getByRole('button', { name: 'Clear saved choice' });
  expect(clear).toHaveAccessibleDescription(/hidden.*access/i);
  expect(screen.getByRole('status')).toHaveTextContent(/hidden.*access/i);
  setAccess(true);
  flush();
  expect(screen.getByRole('switch')).toBeChecked();
  expect(
    screen.queryByRole('button', { name: 'Clear saved choice' })
  ).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

test('clearing a hidden badge keeps the choice until the write succeeds', async () => {
  const { saved, save } = mountBadge();
  const pending = Promise.withResolvers<void>();
  save.mockImplementationOnce(() => pending.promise);
  const clear = screen.getByRole('button', { name: 'Clear saved choice' });
  clear.click();
  flush();
  expect(clear).toBeDisabled();
  expect(saved().showBadge).toBe(true);
  pending.reject(new Error('offline'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/try again/i);
  expect(clear).toBeEnabled();
  expect(saved().showBadge).toBe(true);
  clear.click();
  await waitFor(() => expect(saved().showBadge).toBe(false));
  expect(save.mock.calls).toEqual([
    [{ showBadge: false }],
    [{ showBadge: false }],
  ]);
  expect(screen.queryByRole('switch')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Clear saved choice' })
  ).toBeNull();
});
