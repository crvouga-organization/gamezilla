import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  PHONE,
  TABLET,
  WEB,
} from '@product/auth-devices-client/account-device.example';
import { AccountDevicesScreenView } from '@product/auth-devices-client/account-devices-screen-view';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function mountDevices(
  devices = [PHONE, WEB, TABLET],
  syncFailed = false,
  connected = true
) {
  const refresh = mock(() => {});
  const open = mock(() => {});
  const signOut = mock(() => {});
  const [account, setAccount] = createSignal(
    '3c9d2f10-0000-4000-8000-0000000000aa'
  );
  const [list, setList] = createSignal({ devices, syncFailed });
  const synced = (next = [PHONE, WEB]) => {
    setList({ devices: next, syncFailed: false });
    flush();
  };
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }} destination={router}>
        <AccountDevicesScreenView
          status="ready"
          devices={list().devices}
          accountId={account()}
          syncFailed={list().syncFailed}
          onRefresh={connected ? refresh : undefined}
          onSignIn={() => undefined}
          onOpenDevice={open}
          copy={() => Promise.resolve()}
          signingOutEverywhere={false}
          onSignOutEverywhere={signOut}
          onCancelSignOutEverywhere={() => undefined}
          onConfirmSignOutEverywhere={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { refresh, open, signOut, synced, setAccount };
}

function rowText(deviceId: string): string {
  return screen.getByTestId(Handles.accountDevice(deviceId)).textContent ?? '';
}

test('each device links directly to its own details', () => {
  mountDevices();
  for (const device of [PHONE, WEB, TABLET]) {
    expect(
      screen.getByTestId(Handles.accountDevice(device.id))
    ).toHaveAttribute('href', `/more/account/device/${device.id}`);
  }
});

test('a device with no name is titled by what it is, never by its id', () => {
  mountDevices();
  expect(rowText(WEB.id)).toContain('Web browser on macOS');
  expect(rowText(TABLET.id)).toContain('Unnamed device');
  expect(rowText(WEB.id)).not.toContain(WEB.id.slice(0, 8));
  expect(rowText(TABLET.id)).not.toContain(TABLET.id.slice(0, 8));
});

test('a signed-in device this one cannot see into is not called inactive', () => {
  mountDevices();
  expect(screen.queryByText(/No active session/)).toBeNull();
  expect(rowText(WEB.id)).toContain('Last active');
  expect(rowText(PHONE.id)).toContain('Signed in until');
});

test('each activity or expiry date can wrap independently of the hardware description', () => {
  mountDevices();
  for (const stamp of [/Signed in until/, /Last active/, /Added /]) {
    const line = screen.getByText(stamp);
    expect(line).not.toHaveClass('truncate');
    expect(line).toHaveTextContent(/2026/);
  }
});

test('the list offers the remedy for a device that is not recognised', () => {
  mountDevices();
  expect(screen.getByText("Don't recognise a device?")).toBeTruthy();
  expect(screen.getByTestId(Handles.accountSignOutEverywhere)).toBeTruthy();
});

test('an empty device list after sync failure explains the missing data', () => {
  mountDevices([], true);
  expect(screen.getByText("Couldn't update the device list")).toBeTruthy();
  expect(screen.getByText(/no saved devices to show/i)).toBeTruthy();
  expect(screen.queryByText('No devices to show yet')).toBeNull();
});

test('an incomplete list lets me recheck before the saved rows without opening or ending a session', () => {
  const controls = mountDevices([PHONE], true);
  const check = screen.getByRole('button', { name: 'Refresh devices' });
  const phone = screen.getByTestId(Handles.accountDevice(PHONE.id));
  expect(
    check.compareDocumentPosition(phone) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(screen.getByText(/some devices may be missing/i)).toBeTruthy();
  expect(screen.getByText('Saved on this device')).toBeTruthy();
  expect(controls.refresh).not.toHaveBeenCalled();
  fireEvent.click(check);
  expect(controls.refresh).toHaveBeenCalledOnce();
  expect(screen.getByText(/refresh requested/i)).toBeTruthy();
  expect(screen.getByText('Saved on this device')).toBeTruthy();
  expect(controls.open).not.toHaveBeenCalled();
  expect(controls.signOut).not.toHaveBeenCalled();
  fireEvent.click(phone);
  expect(controls.open).toHaveBeenCalledWith(PHONE.id);
  fireEvent.click(screen.getByTestId(Handles.accountSignOutEverywhere));
  expect(controls.signOut).toHaveBeenCalledOnce();
});

test('a device that has no saved rows can request the missing list', () => {
  const controls = mountDevices([], true);
  expect(screen.queryByText(/when you reconnect/i)).toBeNull();
  const check = screen.getByRole('button', { name: 'Refresh devices' });
  check.focus();
  fireEvent.click(check);
  expect(controls.refresh).toHaveBeenCalledOnce();
  controls.synced([]);
  expect(screen.getByText('No devices to show yet')).toHaveFocus();
});

test.each([true, false])(
  'refresh hands focus to the updated count with a saved device = %p',
  (saved) => {
    const controls = mountDevices(saved ? [PHONE] : [], true);
    const check = screen.getByRole('button', { name: 'Refresh devices' });
    check.focus();
    fireEvent.click(check);
    expect(controls.refresh).toHaveBeenCalledOnce();
    expect(check).toHaveFocus();
    controls.synced();
    expect(screen.queryByText('Refresh devices')).toBeNull();
    expect(screen.getByRole('heading', { name: '2 devices' })).toHaveFocus();
    expect(rowText(PHONE.id)).toContain('This device');
    expect(rowText(WEB.id)).toContain('Last active');
    expect(controls.open).not.toHaveBeenCalled();
    expect(controls.signOut).not.toHaveBeenCalled();
  }
);

test('an updated copy of the retained device keeps focus where the reader moved it', () => {
  const controls = mountDevices([PHONE], true);
  const check = screen.getByRole('button', { name: 'Refresh devices' });
  check.focus();
  fireEvent.click(check);
  const phone = screen.getByTestId(Handles.accountDevice(PHONE.id));
  phone.focus();
  controls.synced([{ ...PHONE, osVersion: '18.5' }, WEB]);
  expect(screen.getByTestId(Handles.accountDevice(PHONE.id))).toBe(phone);
  expect(phone).toHaveTextContent('18.5');
  expect(phone).toHaveFocus();
});

test('a background recovery does not take focus', () => {
  const controls = mountDevices([PHONE], true);
  controls.synced();
  expect(screen.getByRole('heading', { name: '2 devices' })).not.toHaveFocus();
});

test('a pending refresh does not follow the user to a different account', () => {
  const controls = mountDevices([PHONE], true);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh devices' }));
  expect(screen.getByText(/refresh requested/i)).toBeTruthy();
  controls.setAccount('3c9d2f10-0000-4000-8000-0000000000bb');
  flush();
  expect(screen.queryByText(/refresh requested/i)).toBeNull();
  controls.synced();
  expect(screen.getByRole('heading', { name: '2 devices' })).not.toHaveFocus();
});

test('while offline the list says when it will recheck and keeps the saved device accessible', () => {
  mountDevices([PHONE], true, false);
  expect(screen.getByText(/check again when you reconnect/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Refresh devices' })).toBeNull();
  expect(screen.getByTestId(Handles.accountDevice(PHONE.id))).toHaveAttribute(
    'href',
    `/more/account/device/${PHONE.id}`
  );
});

test('a current list needs no extra refresh request or offline warning', () => {
  const controls = mountDevices([PHONE]);
  expect(screen.queryByRole('button', { name: 'Refresh devices' })).toBeNull();
  expect(screen.queryByText('Saved on this device')).toBeNull();
  expect(controls.refresh).not.toHaveBeenCalled();
});
