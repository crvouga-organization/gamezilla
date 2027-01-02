import { afterEach, expect, test } from 'bun:test';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Application } from '@platform/ui-semantic-client/semantic-page';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import {
  LanguagePreferenceSlot,
  type LanguageSource,
} from '@product/app-module-client/client';
import type { LanguageChoice } from '@product/app-module-shared/language';
import { LanguageHost } from '@product/app-root-client/app-shell-provider';
import { useLastSyncedLabel } from '@product/app-root-client/connection-copy';
import {
  ConnectionScreenView,
  useConnectionExplanation,
} from '@product/app-root-client/connection-screen-view';
import {
  LanguageScope,
  resolveLanguage,
} from '@product/app-root-client/language';
import { LanguageSetting } from '@product/app-root-client/language-setting';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { isolateName } from '@product/app-root-shared/i18n-boot';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Loading, Show } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('match device preferences in order, honour overrides and fall back to English', () => {
  expect(resolveLanguage('device', ['de-CH', 'PL-pl', 'ar'])).toBe('pl');
  expect(resolveLanguage('device', ['ar-EG'])).toBe('ar');
  expect(resolveLanguage('en', ['pl'])).toBe('en');
  expect(resolveLanguage('device', ['xx', ''])).toBe('en');
  expect(resolveLanguage('device', [])).toBe('en');
  expect(isolateName('Ada علي')).toBe('\u2068Ada علي\u2069');
});

test('a saved choice wins over the device, updates the mounted screen and mirrors Arabic', async () => {
  const [choice, setChoice] = createSignal<LanguageChoice>('pl');
  const [count, setCount] = createSignal(22);
  renderChrome(() => (
    <LanguagePreferenceSlot
      value={({ children }) =>
        children({
          choice,
          save: async (next) => {
            setChoice(next);
            return true;
          },
        })
      }
    >
      <LanguageHost>
        <Application scope="administration">
          <LanguageScope>
            <SettingsScreenView
              connectivity="online"
              offlinePlay="ready"
              install="share"
              offline={false}
              canViewBilling={false}
              version="1.0"
              bugReportsWaiting={count()}
              onReportBug={() => undefined}
              onOfflineChange={() => undefined}
              onNavigate={() => undefined}
            />
          </LanguageScope>
        </Application>
      </LanguageHost>
    </LanguagePreferenceSlot>
  ));
  await screen.findByText('Stan połączenia');
  expect(screen.getByText('Dodaj do ekranu początkowego')).toBeTruthy();
  await screen.findByText('22 opinie czekają na wysłanie');
  setCount(12);
  flush();
  expect(screen.getByText('12 opinii czeka na wysłanie')).toBeTruthy();
  fireEvent.click(screen.getByTestId('language-ar'));
  flush();
  const link = await screen.findByText('حالة الاتصال');
  expect(screen.getByText('إضافة إلى الشاشة الرئيسية')).toBeTruthy();
  expect(link.closest('[lang="ar"][dir="rtl"]')).toBeTruthy();
  expect(choice()).toBe('ar');
  fireEvent.click(screen.getByTestId('language-device'));
  flush();
  expect(
    (await screen.findByText('Connection status')).closest('[dir="ltr"]')
  ).toBeTruthy();
  expect(choice()).toBe('device');
});

test('a chosen language shows as chosen while it is still being saved and returns when it is refused', async () => {
  // regression: language-choice-waits-for-its-save
  const answer = Promise.withResolvers<boolean>();
  renderChrome(() => (
    <LanguagePreferenceSlot
      value={({ children }) =>
        children({ choice: () => 'device', save: () => answer.promise })
      }
    >
      <LanguageHost>
        <Application scope="administration">
          <LanguageScope>
            <LanguageSetting />
          </LanguageScope>
        </Application>
      </LanguageHost>
    </LanguagePreferenceSlot>
  ));
  const polish = await screen.findByTestId('language-pl');
  const chosen = (option: Element) =>
    option.getAttribute('aria-checked') ?? option.getAttribute('aria-pressed');
  fireEvent.click(polish);
  flush();
  expect(chosen(screen.getByTestId('language-pl'))).toBe('true');
  answer.resolve(false);
  await screen.findByText('Couldn’t save your language. Try again.');
  expect(chosen(screen.getByTestId('language-device'))).toBe('true');
});

const syncedAt = 1735732800000;

function ConnectionLabels() {
  const explain = useConnectionExplanation();
  const date = useLastSyncedLabel();
  return (
    <>
      {explain('connected')} {date(syncedAt)}
    </>
  );
}

test('the retained Settings page restores Polish after leaving Connection and English outside the flow', async () => {
  const [route, visit] = createSignal('settings');
  renderChrome(() => (
    <LanguagePreferenceSlot
      value={({ children }) =>
        children({ choice: () => 'pl', save: async () => true })
      }
    >
      <LanguageHost>
        <LanguageScope active={route() === 'settings'}>
          <ConnectionLabels />
        </LanguageScope>
        <Show when={route() === 'connection'}>
          <LanguageScope active={true}>{null}</LanguageScope>
        </Show>
      </LanguageHost>
    </LanguagePreferenceSlot>
  ));
  const date = dateTimeFormat('pl', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(syncedAt));
  const polish = 'Połączono z ' + isolateName(PRODUCT_NAME) + '. ' + date;
  await screen.findByText(polish);
  visit('connection');
  flush();
  await screen.findByText(polish);
  visit('settings');
  flush();
  await screen.findByText(polish);
  visit('outside');
  flush();
  await screen.findByText(/can be reached/);
});

// regression: settings-waited-for-the-saved-language
test('Settings is there at once and takes the saved language when it arrives', async () => {
  const saved: LanguageChoice[] = [];
  const [choice, setChoice] = createSignal<LanguageChoice>('pl');
  const download = Promise.withResolvers<void>();
  const LateLanguage = deferredComponent(async () => {
    await download.promise;
    const Late: LanguageSource = (props) => (
      <>
        {props.children({
          choice,
          save: async (next) => {
            saved.push(next);
            setChoice(next);
            return true;
          },
        })}
      </>
    );
    return { default: Late };
  });
  renderChrome(() => (
    <LanguagePreferenceSlot value={LateLanguage}>
      <LanguageHost>
        <Application scope="administration">
          <Loading fallback={<Narrative purpose="body">Opening</Narrative>}>
            <LanguageScope>
              <SettingsScreenView
                connectivity="online"
                offlinePlay="ready"
                install="share"
                offline={false}
                canViewBilling={false}
                version="1.0"
                bugReportsWaiting={0}
                onReportBug={() => undefined}
                onOfflineChange={() => undefined}
                onNavigate={() => undefined}
              />
            </LanguageScope>
          </Loading>
        </Application>
      </LanguageHost>
    </LanguagePreferenceSlot>
  ));
  flush();
  expect(screen.queryByText('Opening')).toBeNull();
  expect(screen.getByText('Connection status')).toBeTruthy();
  const polish = screen.getByTestId('language-pl');
  download.resolve();
  await screen.findByText('Stan połączenia');
  expect(screen.getByTestId('language-pl')).toBe(polish);
  fireEvent.click(screen.getByTestId('language-device'));
  flush();
  await screen.findByText('Connection status');
  expect(saved).toEqual(['device']);
});

test.each<[LanguageChoice, string, string]>([
  ['pl', 'Sprawdź ponownie', 'Urządzenie jest offline'],
  ['ar', 'تحقق مرة أخرى', 'هذا الجهاز غير متصل'],
])(
  'checking again gives the new connection result in %s',
  async (language, check, result) => {
    renderChrome(() => (
      <LanguagePreferenceSlot
        value={({ children }) =>
          children({ choice: () => language, save: async () => true })
        }
      >
        <LanguageHost>
          <TaskSession scope="messages">
            <LanguageScope>
              <ConnectionScreenView
                cause="unreachable"
                lastSyncedAtMs={null}
                perfEnabled={false}
                onCheckAgain={async () => 'deviceOffline'}
                onNavigate={() => undefined}
              />
            </LanguageScope>
          </TaskSession>
        </LanguageHost>
      </LanguagePreferenceSlot>
    ));
    await screen.findByText(check);
    fireEvent.click(screen.getByTestId('connection-check-again'));
    expect((await screen.findByTestId('toast')).textContent).toContain(result);
  }
);

test('an open page follows changes to the device language unless the player chose an override', async () => {
  const [choice, setChoice] = createSignal<LanguageChoice>('device');
  const original = Object.getOwnPropertyDescriptor(navigator, 'languages');
  const WindowEvent = eventConstructor(window);
  const change = (language: string) => {
    Object.defineProperty(navigator, 'languages', {
      value: ['de', language],
      configurable: true,
    });
    window.dispatchEvent(new WindowEvent('languagechange'));
    flush();
  };
  try {
    change('pl-PL');
    renderChrome(() => (
      <LanguagePreferenceSlot
        value={({ children }) => children({ choice, save: async () => true })}
      >
        <LanguageHost>
          <Application scope="administration">
            <LanguageScope>
              <ConnectionLabels />
            </LanguageScope>
          </Application>
        </LanguageHost>
      </LanguagePreferenceSlot>
    ));
    await screen.findByText(/Połączono z/);
    change('ar-EG');
    const label = await screen.findByText(/تم الاتصال بتطبيق/);
    expect(label.closest('[lang="ar"][dir="rtl"]')).toBeTruthy();
    setChoice('en');
    flush();
    await screen.findByText(/can be reached/);
    change('pl-PL');
    expect(screen.getByText(/can be reached/)).toBeTruthy();
    setChoice('device');
    flush();
    await screen.findByText(/Połączono z/);
  } finally {
    if (original) Object.defineProperty(navigator, 'languages', original);
    else Reflect.deleteProperty(navigator, 'languages');
  }
});
