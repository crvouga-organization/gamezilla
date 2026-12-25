import { expect, test } from 'bun:test';
import { waitFor } from '@solidjs/testing-library';
import { openNotificationsEmulator } from '../src/notifications-emulator';

test('the notification screens draw themselves into their element, once it is opened', async () => {
  const opened = openNotificationsEmulator(() => []);
  document.body.append(opened.element);
  try {
    expect(opened.element.childElementCount).toBe(0);
    await waitFor(() =>
      expect(opened.element.childElementCount).toBeGreaterThan(0)
    );
    const text = opened.element.textContent ?? '';
    expect(text).toContain('Notifications');
    expect(text).not.toContain('could not be loaded');
    expect(text).toContain('No messaging emulators found yet');
  } finally {
    opened.dispose();
    opened.element.remove();
  }
});
