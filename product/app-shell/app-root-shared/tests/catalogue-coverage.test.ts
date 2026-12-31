import { expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { compileInlineMessage } from '@product/app-root-shared/i18n-boot';
import { converted, drafts, english } from './catalogue-coverage';

function slots(message: string): string[] {
  return [...message.matchAll(/\{(\w+)(?:\}|, plural,)/g)]
    .map((match) => match[1] ?? '')
    .sort();
}

test('every extracted flow message is translated with its original slots', () => {
  expect(converted.size).toBeGreaterThan(100);
  for (const [language, messages] of Object.entries(drafts)) {
    for (const id of converted)
      expect(messages[id]?.trim(), `${language} ${id}`).toBeTruthy();
    for (const [id, message] of Object.entries(messages)) {
      const source = english[id]?.message ?? english[id]?.translation;
      expect(source, id).toBeDefined();
      expect(slots(message), id).toEqual(slots(source ?? ''));
    }
  }
});

test('Arabic zero, one, two, few, many and other use the locale’s plural and number rules', () => {
  const runtime = setupI18n({ locale: 'ar', messages: drafts });
  runtime.setMessagesCompiler(compileInlineMessage);
  const feedback = (count: number) => runtime._('KiBpyt', { count });
  expect(feedback(0)).toStartWith('لا توجد');
  expect(feedback(1)).toStartWith('ملاحظة واحدة');
  expect(feedback(2)).toStartWith('ملاحظتان');
  for (const [count, noun] of [
    [7, 'ملاحظات'],
    [13, 'ملاحظة'],
    [1100, 'ملاحظة'],
  ] as const) {
    expect(feedback(count)).toStartWith(`${runtime.number(count)} ${noun}`);
  }
});
