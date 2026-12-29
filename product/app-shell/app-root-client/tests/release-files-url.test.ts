import { expect, test } from 'bun:test';
import {
  companionRecordingsUrl,
  releaseFilesUrl,
} from '@product/app-root-client/release-files-url';
import {
  apiHost,
  brandOrigin,
  webOrigin,
} from '@product/product-identity-shared/brand-hosts';

const LIVE_API = `https://${apiHost()}`;
const LOCAL_API = 'http://127.0.0.1:5276';

test('the website reads the files it was released with', () => {
  for (const page of [webOrigin(), brandOrigin()]) {
    for (const server of [LIVE_API, page]) {
      expect(releaseFilesUrl(server, page)).toBe(page);
      expect(companionRecordingsUrl(server, page)).toBe(`${page}/voice`);
    }
  }
});

test('an installed app reads them from the website', () => {
  for (const page of ['https://localhost', 'capacitor://localhost']) {
    expect(releaseFilesUrl(LIVE_API, page)).toBe(webOrigin());
    expect(companionRecordingsUrl(LIVE_API, page)).toBe(`${webOrigin()}/voice`);
  }
});

test('a local stack has no released files, so its own server plays the recordings', () => {
  expect(releaseFilesUrl(LOCAL_API, 'http://localhost:3000')).toBeNull();
  expect(companionRecordingsUrl(LOCAL_API, 'http://localhost:3000')).toBe(
    `${LOCAL_API}/api/tts/audio`
  );
});
