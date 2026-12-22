import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { messages } from '@libs/app-root-shared-ts/en-messages';
import { compileInlineMessage } from '@libs/app-root-shared-ts/i18n-boot';
import { formatter } from '@lingui/format-po';

const source = new URL('../locales/en/messages.po', import.meta.url);

test('every sentence built into the app reads the same as in the English catalogue, so the app never downloads it', async () => {
  const catalog = await formatter().parse(readFileSync(source, 'utf8'), {
    locale: 'en',
    sourceLocale: 'en',
    filename: source.pathname,
  });
  const inline = Object.fromEntries(
    Object.keys(messages).map((id) => [
      id,
      compileInlineMessage(catalog[id]?.message ?? ''),
    ])
  );
  expect(Object.keys(messages).length).toBeGreaterThan(1000);
  expect(inline).toEqual(messages);
});
