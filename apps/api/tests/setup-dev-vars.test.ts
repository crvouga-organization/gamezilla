import { expect, test } from 'bun:test';
import { DEFAULT_LOCAL_PREVIEW_API_ORIGIN } from '@product/app-config-shared/local-preview-api-origin';
import { readApiUrlForDevVars } from '../scripts/setup-dev-vars';

test('the explicit preview origin takes precedence over a local Vite origin', () => {
  expect(
    readApiUrlForDevVars({
      LOCAL_PREVIEW_API_ORIGIN: ' http://127.0.0.1:8080 ',
      VITE_API_URL: 'http://localhost:5173',
    })
  ).toBe('http://127.0.0.1:8080');
});

test('only loopback HTTP origins are inferred from Vite', () => {
  for (const url of [
    'http://127.0.0.1:8787',
    'https://localhost:8443',
    'http://[::1]:8788',
  ]) {
    expect(readApiUrlForDevVars({ VITE_API_URL: url + '/' })).toBe(url);
  }
  for (const url of [
    'http://localhost.example.test',
    'http://example.test/?host=127.0.0.1',
    'http://localhost@example.test',
    'https://user@localhost',
    'ftp://127.0.0.1',
    'not localhost',
    '',
  ]) {
    expect(readApiUrlForDevVars({ VITE_API_URL: url })).toBe(
      DEFAULT_LOCAL_PREVIEW_API_ORIGIN
    );
  }
});
