// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const requirements = {
  'privacy.html': ['Information we use', 'Retention and your choices'],
  'terms.html': ['Paid subscription and cancellation'],
  'delete-account.html': [
    'Confirm permanent deletion',
    'href="/more/account"',
    'Retention and your choices',
  ],
};

function assertContact(domain: string, address: string): void {
  const contact = new URL(address);
  const host =
    contact.protocol === 'mailto:'
      ? contact.pathname.split('@')[1]
      : contact.hostname;
  const reserved =
    /(?:^|\.)(?:example|localhost|test|invalid|example\.(?:org|com|net))\.?$/i;
  if (!host || reserved.test(host) || reserved.test(domain))
    throw new Error('Production requires a public domain and contact');
}

export function assertPublicPages(
  dist: string,
  brand: {
    readonly domain: string;
    readonly securityContact: string;
  }
): void {
  assertContact(brand.domain, brand.securityContact);
  for (const [file, markers] of Object.entries(requirements)) {
    const html = readFileSync(join(dist, file), 'utf8');
    const identity = brand.securityContact.replaceAll('&', '&amp;');
    if (
      /<script\b/i.test(html) ||
      !html.includes(`mailto:privacy@${brand.domain}`) ||
      ![...markers, identity].every((marker) => html.includes(marker))
    )
      throw new Error(
        `Invalid production page ${file}. Check its content and configured identity.`
      );
  }
}
