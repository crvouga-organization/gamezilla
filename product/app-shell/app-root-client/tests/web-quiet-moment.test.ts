import { expect, test } from 'bun:test';
import { wouldAskBeforeLeaving } from '@product/app-root-client/web-quiet-moment';

test('a page asks before leaving only while something refuses', () => {
  const page = new EventTarget();
  expect(wouldAskBeforeLeaving(page)).toBe(false);
  const refuse = (event: Event) => event.preventDefault();
  page.addEventListener('beforeunload', refuse);
  expect(wouldAskBeforeLeaving(page)).toBe(true);
  page.removeEventListener('beforeunload', refuse);
  expect(wouldAskBeforeLeaving(page)).toBe(false);
});
