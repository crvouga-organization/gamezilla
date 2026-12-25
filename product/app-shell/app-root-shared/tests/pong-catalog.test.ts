import { expect, test } from 'bun:test';
import { i18n } from '@product/app-root-shared/i18n';

// regression: pong-copy-missing-lingui-catalog
test.each([
  ['OKpBfL', 'Pong'],
  ['ym0obM', 'Points to win'],
  ['09Tv5j', 'Reconnecting…'],
])('Pong catalog key %s resolves to readable English', (id, english) => {
  expect(i18n._(id)).toBe(english);
});
