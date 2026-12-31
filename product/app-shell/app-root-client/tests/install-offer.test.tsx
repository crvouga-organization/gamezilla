import { afterEach, expect, test } from 'bun:test';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { createInstallOffer } from '@product/app-root-client/wall-install-offer';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('only a player with saved games can use the one-shot browser prompt', () => {
  const host = new EventTarget();
  const offer = createInstallOffer();
  offer.listen(host);
  let prompts = 0;
  const event = Object.assign(
    new Event('beforeinstallprompt', { cancelable: true }),
    {
      prompt: async () => {
        prompts++;
      },
    }
  );
  host.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  const [ready, setReady] = createSignal(false);
  const [available, setAvailable] = createSignal(offer.available());
  const stop = offer.subscribe(() => setAvailable(offer.available()));
  renderChrome(() => (
    <SettingsScreenView
      connectivity="online"
      offline={false}
      canViewBilling={false}
      version="1"
      bugReportsWaiting={0}
      onReportBug={() => undefined}
      onOfflineChange={() => undefined}
      onNavigate={() => undefined}
      offlinePlay={ready() ? 'ready' : 'preparing'}
      install={available() ? offer.prompt : undefined}
    />
  ));
  expect(screen.queryByText('Install app')).toBeNull();
  setReady(true);
  flush();
  expect(prompts).toBe(0);
  fireEvent.click(screen.getByText('Install app'));
  flush();
  expect(prompts).toBe(1);
  expect(screen.queryByText('Install app')).toBeNull();
  offer.prompt();
  expect(prompts).toBe(1);
  stop();
});

test('an install from the browser menu withdraws the invitation', () => {
  const host = new EventTarget();
  const offer = createInstallOffer();
  offer.listen(host);
  host.dispatchEvent(
    Object.assign(new Event('beforeinstallprompt'), {
      prompt: async () => undefined,
    })
  );
  expect(offer.available()).toBe(true);
  host.dispatchEvent(new Event('appinstalled'));
  expect(offer.available()).toBe(false);
});
