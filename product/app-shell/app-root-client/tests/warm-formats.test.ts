import { expect, test } from 'bun:test';
import { warmFormats } from '@product/app-root-client/warm-formats';

function warming() {
  const app = new AbortController();
  const quiet = Promise.withResolvers<void>();
  let formats = 0;
  const done = warmFormats(
    app.signal,
    () => quiet.promise,
    () => {
      formats += 1;
    }
  );
  return {
    close: () => app.abort(),
    pause: async () => {
      quiet.resolve();
      await done;
    },
    formats: () => formats,
  };
}

// regression: first-date-freezes-a-page
test('the language data for dates is read in a quiet moment, not by the first page that shows one', async () => {
  const app = warming();
  await Promise.resolve();
  expect(app.formats()).toBe(0);
  await app.pause();
  expect(app.formats()).toBe(1);
});

test('a closed app reads no language data any more', async () => {
  const app = warming();
  app.close();
  await app.pause();
  expect(app.formats()).toBe(0);
});
