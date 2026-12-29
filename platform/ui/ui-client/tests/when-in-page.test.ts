import { afterEach, expect, test } from 'bun:test';
import { createRoot, flush } from 'solid-js';
import { createElementWidth } from '../src/create-keyed-widths';
import { whenInPage } from '../src/element-handle';

afterEach(() => document.body.replaceChildren());

const partOfATemplate = (): HTMLElement =>
  document.implementation.createHTMLDocument('').createElement('div');

const inserted = async (part: HTMLElement): Promise<void> => {
  document.body.append(part);
  await Promise.resolve();
};

test('a part on the page starts at once and stops when it is told to', () => {
  const part = document.createElement('div');
  document.body.append(part);
  const seen: unknown[] = [];
  const stop = whenInPage(part, (view) => {
    seen.push(view);
    return () => seen.push('stopped');
  });
  expect(seen).toEqual([window]);
  stop();
  expect(seen).toEqual([window, 'stopped']);
});

test('a part that is not on the page yet starts once, as soon as it is inserted', async () => {
  const part = partOfATemplate();
  const seen: unknown[] = [];
  const stop = whenInPage(part, (view) => {
    seen.push(view);
    return () => seen.push('stopped');
  });
  await inserted(document.createElement('p'));
  expect(seen).toEqual([]);
  await inserted(part);
  await inserted(document.createElement('p'));
  expect(seen).toEqual([window]);
  stop();
  expect(seen).toEqual([window, 'stopped']);
});

test('a part that is dropped before it is inserted never starts', async () => {
  const part = partOfATemplate();
  let started = false;
  whenInPage(part, () => {
    started = true;
    return undefined;
  })();
  await inserted(part);
  expect(started).toBe(false);
});

test('a width asked for before its part is shown is right when it is inserted', async () => {
  const part = partOfATemplate();
  part.getBoundingClientRect = () =>
    new DOMRect(0, 0, part.isConnected ? 320 : 0, 40);
  const { width, dispose } = createRoot((stop) => ({
    width: createElementWidth(() => part),
    dispose: stop,
  }));
  flush();
  expect(width()).toBe(0);
  await inserted(part);
  flush();
  expect(width()).toBe(320);
  dispose();
});
