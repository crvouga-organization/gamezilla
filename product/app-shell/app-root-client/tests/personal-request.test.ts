import { expect, test } from 'bun:test';
import { personalApiPath } from '@product/app-root-client/personal-request';

test('a request is personal when it asks the API for this person', () => {
  expect(personalApiPath('https://api.test/api/query')).toBe('/api/query');
  expect(personalApiPath('/api/identity/anon/ensure')).toBe(
    '/api/identity/anon/ensure'
  );
  expect(personalApiPath(new Request('https://api.test/api/mutations'))).toBe(
    '/api/mutations'
  );
});

test('a name that only starts like a shared path is still personal', () => {
  expect(personalApiPath('/api/answers-of-mine')).toBe('/api/answers-of-mine');
});

test('files and answers for everyone are not', () => {
  for (const href of [
    'https://site.test/answers/index.json',
    'https://site.test/voice/hello.mp3',
    'https://api.test/api/answers?ask=%5B%22packs%22%5D',
    'https://api.test/api/tts/audio/index.json',
  ])
    expect(personalApiPath(new URL(href))).toBeNull();
});
