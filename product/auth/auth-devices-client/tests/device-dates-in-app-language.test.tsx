import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  PHONE,
  WEB,
} from '@product/auth-devices-client/account-device.example';
import { AccountDeviceListCaptionText } from '@product/auth-devices-client/account-device-list-caption-text';
import { AccountDeviceMetaGrid } from '@product/auth-devices-client/account-device-meta-grid';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

function inGerman(content: () => JSX.Element): string {
  const i18n = setupI18n({ locale: 'de', messages: { de: {} } });
  return (
    render(() => (
      <I18nProvider i18n={i18n}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          {content()}
        </TaskContext>
      </I18nProvider>
    )).container.textContent ?? ''
  );
}

// regression: device-dates-ignore-the-app-language
test('the list of devices writes its dates in the language of the app', () => {
  const list = inGerman(() => <AccountDeviceListCaptionText device={WEB} />);
  expect(list).toContain('30.10.2026');
});

test('the details of a device write their times in the language of the app', () => {
  const details = inGerman(() => <AccountDeviceMetaGrid device={PHONE} />);
  expect(details).toContain('04.03.2026');
  expect(details).toContain('02.12.2026');
});
