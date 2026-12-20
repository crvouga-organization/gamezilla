import { afterEach, expect, test } from 'bun:test';
import { LegalScreenView } from '@libs/app-root-client-ts/legal-screen-view';
import { PRIVACY_POLICY } from '@libs/app-root-client-ts/privacy-policy';
import { publicDocuments } from '@libs/app-root-client-ts/public-documents';
import { SHELL_ROUTE_TABLE } from '@libs/app-root-client-ts/route-table';
import { TERMS_OF_SERVICE } from '@libs/app-root-client-ts/terms-of-service';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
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
  expect(screen.getByText('Effective December 19, 2026')).toBeTruthy();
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
  expect(docs['privacy.html']).toContain('Authorized staff can see');
  expect(docs['privacy.html']).toContain('Effective December 19, 2026');
  expect(docs['terms.html']).toContain('Paid membership and cancellation');
  expect(docs['delete-account.html']).toContain('Confirm permanent deletion');
  expect(docs['delete-account.html']).toContain('within 30 days');
});

test('the campaign puzzles work without opening the app or transmitting moves', () => {
  const html = publicDocuments()['play.html'] ?? '';
  const page = new DOMParser().parseFromString(html, 'text/html');
  expect(page.querySelector('script,iframe,form')).toBeNull();
  expect(page.querySelector('input, a[href="/"]')).toBeNull();
  expect(
    Array.from(page.querySelectorAll('main a'), (link) =>
      link.getAttribute('href')
    )
  ).toEqual(['/local-chess']);
  expect(
    page.querySelector('meta[name="referrer"]')?.getAttribute('content')
  ).toBe('no-referrer');
  expect(
    page.querySelector('meta[property="og:url"]')?.getAttribute('content')
  ).toBe(`https://www.${PRODUCT.brand.domain}/play`);
  expect(page.querySelector('a[href="/privacy"]')).toBeTruthy();
  expect(page.querySelector('a[href="/terms"]')).toBeTruthy();
  const rounds = page.querySelectorAll('section');
  expect(rounds).toHaveLength(3);
  for (const round of rounds) {
    const cells = Array.from(
      round.querySelectorAll('td'),
      (cell) => cell.textContent
    );
    const choices = round.querySelectorAll('details');
    expect(choices.length).toBe(
      cells.filter((value) => value !== 'X' && value !== 'O').length
    );
    const lines = ['123', '456', '789', '147', '258', '369', '159', '357'];
    let wins = 0;
    for (const choice of choices) {
      const square = choice.querySelector('summary')?.textContent?.slice(-1);
      expect(cells[Number(square) - 1]).toBe(square);
      const winsNow = lines.some((line) =>
        [...line].every((n) => n === square || cells[Number(n) - 1] === 'X')
      );
      expect(choice.textContent?.includes('You win!')).toBe(winsNow);
      if (winsNow) wins += 1;
    }
    expect(wins).toBe(1);
  }
});

test('the local puzzle page escapes the brand once in text and attributes', () => {
  const page = publicDocuments({ ...PRODUCT.brand, name: 'A & "B" <C>' })[
    'play.html'
  ];
  expect(page).toContain('A &amp; &quot;B&quot; &lt;C&gt;</title>');
  expect(page).toContain('A &amp; &quot;B&quot; &lt;C&gt;">');
});
