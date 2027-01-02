import { expect, test } from 'bun:test';
import { createFileArrivals } from '@platform/async-shared/arriving-files';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { preloadOpening } from '../src/opening';
import { applyOpeningStyles } from '../src/opening-styles';

type Outcome = 'load' | 'error';
const settlers = new WeakMap<Element, Map<string, () => void>>();

function settleStylesByHand(page: Document): void {
  const create = page.createElement.bind(page);
  Object.defineProperty(page, 'createElement', {
    value: (tag: string) => {
      const node = create(tag);
      const listeners = new Map<string, () => void>();
      settlers.set(node, listeners);
      if (tag === 'link')
        Object.defineProperty(node, 'addEventListener', {
          value: (type: string, listener: () => void) =>
            listeners.set(type, listener),
        });
      return node;
    },
  });
}

function settle(page: Document, index: number, outcome: Outcome): void {
  const link = sheets(page)[index];
  const listener = link && settlers.get(link)?.get(outcome);
  if (listener === undefined) throw new Error('Missing stylesheet');
  listener();
}

function printedPage(styles: string): Document {
  const page = document.implementation.createHTMLDocument('');
  settleStylesByHand(page);
  const meta = page.createElement('meta');
  meta.name = 'opening-styles';
  meta.content = styles;
  const printed = page.createElement('style');
  printed.dataset['printedStyles'] = '';
  page.head.append(meta, printed);
  return page;
}

function sheets(page: Document): HTMLLinkElement[] {
  return [...page.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
}

const hrefs = (page: Document) =>
  sheets(page).map((link) => link.getAttribute('href'));
const isPrinted = (page: Document) =>
  page.querySelector('style[data-printed-styles]') !== null;

async function drain(): Promise<void> {
  for (let step = 0; step < 12; step++) await Promise.resolve();
}

test('the printed rules stay last until every stylesheet is in', async () => {
  const page = printedPage('/assets/root.css /assets/app.css');
  const applied = applyOpeningStyles(page);
  expect(hrefs(page)).toEqual(['/assets/root.css', '/assets/app.css']);
  expect(page.head.lastElementChild?.tagName).toBe('STYLE');
  settle(page, 1, 'load');
  await drain();
  expect(isPrinted(page)).toBe(true);
  settle(page, 0, 'load');
  await applied;
  expect(isPrinted(page)).toBe(false);
});

test('two callers share one download', async () => {
  const page = printedPage('/assets/root.css');
  const first = applyOpeningStyles(page);
  expect(applyOpeningStyles(page)).toBe(first);
  expect(sheets(page)).toHaveLength(1);
});

test('a failed stylesheet rejects, keeps the page styled and can be tried again', async () => {
  const page = printedPage('/assets/root.css');
  const failed = applyOpeningStyles(page);
  settle(page, 0, 'error');
  await expect(failed).rejects.toThrow('Unable to load styles');
  expect(isPrinted(page)).toBe(true);
  expect(hrefs(page)).toEqual(['/assets/root.css']);
  const retried = applyOpeningStyles(page);
  expect(hrefs(page)).toEqual(['/assets/root.css']);
  settle(page, 0, 'load');
  await retried;
  expect(isPrinted(page)).toBe(false);
});

test('a document that names no styles is ready at once', async () => {
  const page = document.implementation.createHTMLDocument('');
  await applyOpeningStyles(page);
  expect(page.querySelector('link')).toBeNull();
});

function downloads() {
  const asked: string[] = [];
  const answers = new Map<string, () => void>();
  const arrives = createFileArrivals({
    timers: createHarnessClock().timers,
    monotonicNow: () => 0,
    isHere: () => false,
    prepare: () => undefined,
    request: (url) => {
      asked.push(url);
      const answer = Promise.withResolvers<Response>();
      answers.set(url, () => answer.resolve(new Response('')));
      return answer.promise;
    },
  });
  return { arrives, asked, answers };
}

test('the styles stage applies every sheet at once and asks for none twice', async () => {
  const page = printedPage('/assets/root.css /assets/app.css');
  const stage = page.createElement('meta');
  stage.name = 'opening-stages';
  stage.content = '/assets/root.css,/assets/a.js /assets/b.js,/assets/a.js';
  page.head.append(stage);
  const { arrives, asked, answers } = downloads();
  const styles = preloadOpening(page, 'opening-styles', arrives).flat();
  expect(styles.map((sheet) => sheet.url)).toEqual([
    '/assets/root.css',
    '/assets/app.css',
  ]);
  expect(new Set(styles.map((sheet) => sheet.evaluate())).size).toBe(1);
  preloadOpening(page, undefined, arrives);
  expect(asked).toEqual([
    '/assets/root.css',
    '/assets/app.css',
    '/assets/a.js',
    '/assets/b.js',
  ]);
  answers.get('/assets/root.css')?.();
  await drain();
  expect(hrefs(page)).toEqual([]);
  answers.get('/assets/app.css')?.();
  await drain();
  expect(hrefs(page)).toEqual(['/assets/root.css', '/assets/app.css']);
  expect(page.head.lastElementChild?.tagName).not.toBe('LINK');
});
