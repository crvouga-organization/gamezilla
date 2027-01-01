import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PushSettingsSection } from '@product/notifications-client/push-settings-section';
import { PushSwitchContext } from '@product/notifications-client/push-switch-context';
import { storyOtherDevices } from '@product/notifications-client/push-switch-row.example';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

test.each(['default', 'denied'] as const)(
  'the all-device action reports its own failure and retries with permission %s',
  async (consent) => {
    const first = Promise.withResolvers<void>();
    const retry = Promise.withResolvers<void>();
    const requests: boolean[] = [];
    renderWithI18n(() => {
      const push = storyOtherDevices(consent, (everywhere) => {
        requests.push(everywhere);
        return requests.length === 1 ? first.promise : retry.promise;
      });
      return (
        <TaskContext scope="content">
          <PushSwitchContext value={() => push}>
            <PushSettingsSection />
          </PushSwitchContext>
        </TaskContext>
      );
    });
    const action = await screen.findByRole('button', {
      name: /Turn off notifications on all devices/,
    });
    action.click();
    flush();
    expect(action).toBeDisabled();
    expect(action).toHaveTextContent(
      'Turning off notifications on all devices…'
    );
    if (consent === 'default')
      expect(screen.getByRole('switch')).toBeDisabled();
    first.reject(new Error('Change refused'));
    const message = await screen.findByText(
      'Couldn’t turn off notifications on all devices.'
    );
    expect(message).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText('Couldn’t turn on. Try again.')).toBeNull();
    if (consent === 'denied') {
      expect(
        screen.getByText(
          'Blocked. Allow notifications in your browser settings.'
        )
      ).toBeVisible();
      expect(screen.queryByRole('switch')).toBeNull();
    } else {
      expect(screen.getByRole('switch')).toHaveAttribute(
        'aria-checked',
        'false'
      );
      expect(screen.getByRole('switch')).toBeEnabled();
    }
    screen.getByRole('button', { name: /Try again/ }).click();
    flush();
    expect(requests).toEqual([true, true]);
    expect(screen.queryByText(/Couldn’t turn off/)).toBeNull();
    expect(action).toBeDisabled();
    retry.resolve();
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
    if (consent === 'default') expect(screen.getByRole('switch')).toBeEnabled();
  }
);
