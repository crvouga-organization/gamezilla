// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const requirements = {
  'play.html': [
    'Round 3 of 3',
    'href="/local-chess"',
    'Your moves stay here',
    'property="og:image"',
    'href="/privacy"',
    'href="/terms"',
  ],
  'privacy.html': ['Information we use', 'Retention and your choices'],
  'terms.html': ['Paid membership and cancellation'],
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
    const identity =
      file === 'play.html'
        ? `https://www.${brand.domain}/play`
        : brand.securityContact.replaceAll('&', '&amp;');
    if (
      /<script\b/i.test(html) ||
      (file !== 'play.html' &&
        !html.includes(`mailto:privacy@${brand.domain}`)) ||
      (file === 'play.html' &&
        /<(?:form|iframe|input)\b|href="\/"/i.test(html)) ||
      ![...markers, identity].every((marker) => html.includes(marker))
    )
      throw new Error(
        `Invalid production page ${file}. Check its content and configured identity.`
      );
  }
  assertLocalPlay(dist);
}

function assertLocalPlay(dist: string): void {
  const index = readFileSync(join(dist, 'index.html'), 'utf8');
  const board = readFileSync(join(dist, 'local-chess.html'), 'utf8');
  const script = readFileSync(join(dist, 'local-chess.js'), 'utf8');
  const license = readFileSync(join(dist, 'chess-license.txt'), 'utf8');
  if (
    !index.includes('data-online-choice') ||
    !index.includes('href="/local-chess"')
  )
    throw new Error('Missing local play choice');
  if (
    !board.includes("connect-src 'none'") ||
    !board.includes('src="/local-chess.js"') ||
    !license.includes('Jeff Hlywa')
  )
    throw new Error('Local chess requires its standalone board and license');
  if (
    script.length === 0 ||
    script.length > 160_000 ||
    /\b(?:import|fetch|localStorage|sessionStorage|indexedDB|WebSocket|XMLHttpRequest|sendBeacon)\b|document\.cookie/.test(
      script
    )
  )
    throw new Error(
      'Check local chess for additional dependencies, storage or network access'
    );
}
