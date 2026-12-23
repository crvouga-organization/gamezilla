import { describe, expect, test } from 'bun:test';
import { answerAppFileReads } from '../src/wall-capacitor-app-files';

const BYTES = 'sound bytes';

function withoutStatus(): Response {
  return Object.defineProperties(new Response(BYTES), {
    status: { value: 0 },
    ok: { value: false },
  });
}

function pageAt(href: string, answer: () => Response) {
  const page = {
    location: { href },
    fetch: (_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(answer()),
  };
  answerAppFileReads(page);
  return page;
}

describe('reading a file the app ships', () => {
  // regression: ios-app-sounds-silent
  test('succeeds in the iOS app however the file is addressed', async () => {
    const page = pageAt('capacitor://localhost/profile', withoutStatus);
    for (const input of [
      '/assets/1-8NbGOuVc.mp3',
      'capacitor://localhost/assets/1-8NbGOuVc.mp3',
      new URL('capacitor://localhost/assets/1-8NbGOuVc.mp3'),
      new Request('capacitor://localhost/assets/1-8NbGOuVc.mp3'),
    ]) {
      const response = await page.fetch(input);
      expect(response.ok).toBe(true);
      expect(await response.text()).toBe(BYTES);
    }
  });

  test('leaves a status 0 from anywhere else as a failure', async () => {
    const page = pageAt('capacitor://localhost/', withoutStatus);
    for (const input of [
      'https://api.example.test/api/sync',
      'capacitor://elsewhere/assets/1.mp3',
    ]) {
      expect((await page.fetch(input)).ok).toBe(false);
    }
  });

  test('passes every answered request through untouched', async () => {
    const answered = new Response('missing', { status: 404 });
    const page = pageAt('capacitor://localhost/', () => answered);
    expect(await page.fetch('/assets/1.mp3')).toBe(answered);
  });
});
