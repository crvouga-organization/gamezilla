import { expect, test } from 'bun:test';
import { serverUrlForPage } from '@product/app-root-shared/api-url';
import {
  brandOrigin,
  webOrigin,
} from '@product/product-identity-shared/brand-hosts';

const LIVE_API = brandOrigin('api');
const LOCAL_API = 'http://127.0.0.1:5276';

// regression: every-request-from-the-website-asks-permission-first
test('the live website asks its own address', () => {
  for (const page of [webOrigin(), brandOrigin()])
    expect(serverUrlForPage(LIVE_API, page)).toBe(page);
});

test('every other page asks the address it was built with', () => {
  const elsewhere = [
    'https://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    webOrigin().replace('https:', 'http:'),
    `${webOrigin()}:8443`.replace('https:', 'http:'),
    brandOrigin('admin'),
    `${webOrigin()}.example.test`,
    'null',
    null,
  ];
  for (const page of elsewhere)
    expect(serverUrlForPage(LIVE_API, page)).toBe(LIVE_API);
});

test('a page that talks to another server keeps talking to it', () => {
  for (const page of [webOrigin(), 'http://localhost:3000'])
    expect(serverUrlForPage(LOCAL_API, page)).toBe(LOCAL_API);
});
