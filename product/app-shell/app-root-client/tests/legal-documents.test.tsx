import { afterEach, expect, test } from 'bun:test';
import { LegalScreenView } from '@product/app-root-client/legal-screen-view';
import { PRIVACY_POLICY } from '@product/app-root-client/privacy-policy';
import { publicDocuments } from '@product/app-root-client/public-documents';
import { SHELL_ROUTE_TABLE } from '@product/app-root-client/route-table';
import { TERMS_OF_SERVICE } from '@product/app-root-client/terms-of-service';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { cleanup, screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('privacy policy explains retention and links to the actual account controls', () => {
  renderChrome(() => (
    <LegalScreenView
      document="privacy"
      sections={PRIVACY_POLICY}
      contact="mailto:privacy@example.test"
    />
  ));
  expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeTruthy();
  expect(screen.getByText('What we keep and why')).toBeTruthy();
  expect(screen.getByText(/Social privacy/)).toBeTruthy();
  expect(screen.getByText(/no separate switch/)).toBeTruthy();
  expect(
    screen.getByText(/within 30 days of confirmed account deletion/)
  ).toBeTruthy();
  expect(screen.getByText(/export is available for seven days/)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Open Account' }).getAttribute('href')
  ).toBe('/more/account');
  expect(
    screen.getByRole('link', { name: 'Terms of Service' }).getAttribute('href')
  ).toBe('/terms');
  expect(
    screen
      .getByRole('link', { name: 'privacy@example.test' })
      .getAttribute('href')
  ).toBe('mailto:privacy@example.test');
});

test('terms distinguish cancellation and account deletion and preserve consumer rights', () => {
  renderChrome(() => (
    <LegalScreenView
      document="terms"
      sections={TERMS_OF_SERVICE}
      contact="https://example.test/contact"
    />
  ));
  expect(
    screen.getByRole('heading', { name: 'Terms of Service' })
  ).toBeTruthy();
  expect(screen.getByText(/Cancellation stops future renewals/)).toBeTruthy();
  expect(
    screen.getByText(/mandatory cancellation, withdrawal, refund/)
  ).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')
  ).toBe('/privacy');
  expect(
    screen
      .getByRole('link', { name: 'https://example.test/contact' })
      .getAttribute('href')
  ).toBe('https://example.test/contact');
  expect(screen.getByText('Effective December 20, 2026')).toBeTruthy();
});

test('both public document addresses are registered in the shell', () => {
  for (const path of ['/privacy', '/terms']) {
    expect(
      SHELL_ROUTE_TABLE.find((route) => route.path === path)?.component
    ).toBeFunction();
  }
});

test('public documents work without scripts, sign-in or browser storage', () => {
  const docs = publicDocuments({
    ...PRODUCT.brand,
    name: 'Games & <Play>',
    securityContact: 'mailto:privacy@example.test',
  });
  for (const file of ['privacy.html', 'terms.html', 'delete-account.html']) {
    const doc = new DOMParser().parseFromString(docs[file] ?? '', 'text/html');
    expect(doc.title).toContain('Games & <Play>');
    expect(doc.querySelector('script')).toBeNull();
    expect(
      doc.querySelector(`a[href="mailto:privacy@${PRODUCT.brand.domain}"]`)
    ).toBeTruthy();
    expect(
      doc.querySelector('a[href="mailto:privacy@example.test"]')
    ).toBeTruthy();
    expect(doc.querySelector('a[href="/more/account"]')).toBeTruthy();
    expect(doc.querySelector('a[href="/delete-account"]')).toBeTruthy();
  }
  expect(docs['privacy.html']).toContain('What we keep and why');
  expect(docs['privacy.html']).toContain('Authorized staff can see');
  expect(docs['privacy.html']).toContain('Effective December 30, 2026');
  expect(docs['privacy.html']).not.toMatch(/AdMob|AdSense|Ad privacy choices/i);
  expect(docs['terms.html']).toContain('Paid subscription and cancellation');
  expect(docs['delete-account.html']).toContain('Confirm permanent deletion');
  expect(docs['delete-account.html']).toContain('within 30 days');
});
