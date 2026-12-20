import { afterEach, expect, test } from 'bun:test';
import { AboutScreen } from '@libs/app-root-client-ts/about-screen';
import { AboutScreenView } from '@libs/app-root-client-ts/about-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(globalThis, 'Capacitor');
});

test('AboutScreen reports capitalized Web platform by default and native names when present', () => {
  renderChrome(() => <AboutScreen />);
  expect(screen.getByText('Platform')).toBeTruthy();
  expect(screen.getByText('Web')).toBeTruthy();
  expect(screen.queryByText('web')).toBeNull();

  cleanup();
  Reflect.set(globalThis, 'Capacitor', { getPlatform: () => 'ios' });
  renderChrome(() => <AboutScreen />);
  expect(screen.getByText('iOS')).toBeTruthy();

  cleanup();
  Reflect.set(globalThis, 'Capacitor', { getPlatform: () => 'android' });
  renderChrome(() => <AboutScreen />);
  expect(screen.getByText('Android')).toBeTruthy();
});

test('AboutScreenView defaults platform to capitalized Web', () => {
  renderChrome(() => (
    <AboutScreenView
      version="1.0.0"
      buildMode="production"
      provenance={null}
      securityContact="security@example.test"
      copy={() => Promise.resolve()}
    />
  ));
  expect(screen.getByText('Web')).toBeTruthy();
  expect(screen.queryByText('web')).toBeNull();
});

test.each([
  ['safety@example.test', 'mailto:safety@example.test'],
  ['https://example.test/contact', 'https://example.test/contact'],
])('safety reports preserve the published destination %s', (contact, href) => {
  renderChrome(() => (
    <AboutScreenView
      version="1.0.0"
      buildMode="production"
      provenance={null}
      securityContact={contact}
      copy={() => Promise.resolve()}
    />
  ));
  for (const name of [
    /Report a player or content/,
    /Report a security problem/,
  ]) {
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(href);
  }
});
