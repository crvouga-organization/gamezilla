/// <reference lib="dom" />

import { afterEach, expect, test } from 'bun:test';
import { watchForNews } from '../src/page-news';

function page(html: string): Element {
  document.body.innerHTML = `<main>${html}</main>`;
  const [main] = document.body.children;
  if (main === undefined) throw new Error('an empty page');
  return main;
}

afterEach(() => {
  document.body.replaceChildren();
});

test('a page that nobody touches has no news', () => {
  const main = page('Hello');
  const news = watchForNews();
  main.setAttribute('data-pressed', 'true');
  main.removeAttribute('data-pressed');
  expect([...news.take()]).toEqual([]);
  expect(news.hasSpoken()).toBe(false);
  news.stop();
});

test('new text, new elements and changed attributes are news once', () => {
  const main = page('Hello');
  const news = watchForNews();
  main.append('!');
  main.setAttribute('data-pressed', 'true');
  expect(news.take().size).toBe(2);
  expect(news.take().size).toBe(0);
  news.stop();
});

test.each([
  ['a dialog', '<div role="dialog">Really?</div>'],
  ['a note', '<p role="status">Saved</p>'],
  [
    'a note inside something else',
    '<div><p aria-live="polite">Saved</p></div>',
  ],
])('%s that arrives speaks to the person', (_what, html) => {
  const main = page('Hello');
  const news = watchForNews();
  main.insertAdjacentHTML('beforeend', html);
  expect(news.hasSpoken()).toBe(true);
  news.stop();
});

test('a note that was there before and an ordinary paragraph say nothing new', () => {
  const main = page('<p role="status">Saved</p>');
  const news = watchForNews();
  main.insertAdjacentHTML('beforeend', '<p>More text</p>');
  expect(news.hasSpoken()).toBe(false);
  expect(news.take().size).toBe(1);
  news.stop();
});
