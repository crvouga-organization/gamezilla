import type { ContractCase } from './contract';
import { becomes, hears, journalAfterReturn, quiet } from './contract';

const STANDARD = 'https://html.spec.whatwg.org/multipage/webstorage.html';

export const STORAGE_CASES: readonly ContractCase[] = [
  {
    id: 'storage/keeps-text-by-key',
    capability: 'storage',
    says: 'A value stays until it is replaced or removed, and a key without a value answers null.',
    basis: STANDARD,
    play: async (browser) => {
      const tab = await browser.open();
      return [
        await tab.ask('get', 'device', 'a'),
        await tab.ask('set', 'device', 'a', ''),
        await tab.ask('get', 'device', 'a'),
        await tab.ask('set', 'device', 'a', 'ä€😀'),
        await tab.ask('get', 'device', 'a'),
        await tab.ask('remove', 'device', 'a').then(() => 'removed'),
        await tab.ask('remove', 'device', 'a').then(() => 'removed'),
        await tab.ask('get', 'device', 'a'),
      ];
    },
    expected: [null, 'kept', '', 'kept', 'ä€😀', 'removed', 'removed', null],
  },
  {
    id: 'storage/tabs-share-the-device-area',
    capability: 'storage',
    says: 'Tabs of one site see each other in the device area and never in the tab area.',
    basis: STANDARD,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await first.ask('set', 'device', 'shared', 'yes');
      await first.ask('set', 'tab', 'own', 'yes');
      return [
        await becomes(
          browser,
          () => second.ask('get', 'device', 'shared'),
          'yes'
        ),
        await second.ask('get', 'tab', 'own'),
        await first.ask('get', 'tab', 'own'),
      ];
    },
    expected: ['yes', null, 'yes'],
  },
  {
    id: 'storage/other-tabs-hear-of-changes',
    capability: 'storage',
    says: 'Every other tab hears once of each change. The tab that made it hears nothing, and writing the same value again is no change.',
    basis: STANDARD,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await Promise.all([first, second].map((tab) => tab.ask('watch')));
      await Promise.all([first, second].map((tab) => tab.ask('heard')));
      await first.ask('set', 'device', 'a', '1');
      await first.ask('set', 'device', 'a', '1');
      await first.ask('set', 'device', 'b', '1');
      await first.ask('remove', 'device', 'a');
      await first.ask('remove', 'device', 'a');
      await first.ask('set', 'tab', 'c', '1');
      const heard = await hears(browser, second, 3);
      return [heard, await quiet(browser, second), await quiet(browser, first)];
    },
    expected: [['changed a', 'changed b', 'changed a'], [], []],
  },
  {
    id: 'storage/a-kept-page-returns-to-changes',
    capability: 'storage',
    says: 'A page that returns reads what others wrote meanwhile. It cannot count on hearing of it.',
    basis: STANDARD,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await first.ask('follow', 'a');
      await first.leave();
      await browser.pause(300);
      await second.ask('set', 'device', 'a', '1');
      await browser.pause(300);
      const journal = await journalAfterReturn(browser, {
        left: first,
        other: second,
      });
      return journal.slice(journal.indexOf('hidden') + 1);
    },
    expected: ['visible', 'restored', 'reads 1'],
    differs: {
      chromium: {
        expected: [
          'freeze',
          'resume',
          'visible',
          'restored',
          'reads 1',
          'heard a',
        ],
        because: 'Chromium keeps the news for the page until it returns.',
      },
      firefox: {
        expected: ['visible', 'restored', 'reads 1'],
        or: [['shown']],
        because:
          'Firefox can decline to cache a page. Both pagehide and pageshow then report persisted as false.',
      },
      webkit: {
        expected: ['shown'],
        because:
          'The WebKit that Playwright builds for Linux does not keep pages. Safari does.',
      },
    },
  },
  {
    id: 'storage/refuses-what-does-not-fit',
    capability: 'storage',
    says: 'A full area refuses the write, says so by name, and keeps what was there.',
    basis: STANDARD,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.ask('set', 'device', 'before', 'still here');
      const refused = String(await tab.ask('fill', 'device'));
      return [refused, await tab.ask('get', 'device', 'before')];
    },
    expected: ['QuotaExceededError after 4 MiB', 'still here'],
  },
  {
    id: 'storage/tab-area-survives-a-reload',
    capability: 'storage',
    says: 'The tab area survives a reload and ends with the tab.',
    basis: STANDARD,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.ask('set', 'tab', 'own', 'yes');
      await tab.reload();
      const kept = await tab.ask('get', 'tab', 'own');
      await tab.close();
      const next = await browser.open();
      return [kept, await next.ask('get', 'tab', 'own')];
    },
    expected: ['yes', null],
  },
  {
    id: 'storage/can-be-refused-completely',
    capability: 'storage',
    says: 'A page without an address of its own, or a person who forbids it, has no areas. Every use then fails with SecurityError.',
    basis: STANDARD,
    play: async (browser) => {
      const tab = await browser.open({ hasStorage: false });
      return [
        await tab.ask('get', 'device', 'a'),
        await tab.ask('set', 'device', 'a', '1'),
        await tab.ask('get', 'tab', 'a'),
      ];
    },
    expected: ['SecurityError', 'SecurityError', 'SecurityError'],
  },
  {
    id: 'storage/survives-an-ordinary-end',
    capability: 'storage',
    says: 'The device area survives when the browser is closed the ordinary way.',
    basis: STANDARD,
    restarts: true,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.ask('set', 'device', 'a', '1');
      await browser.restart('closed');
      return (await browser.open()).ask('get', 'device', 'a');
    },
    expected: '1',
  },
  {
    id: 'storage/a-killed-browser-may-forget-the-newest',
    capability: 'storage',
    says: 'A browser writes the device area to disk later. If it is killed at once, the newest values can be missing.',
    basis: STANDARD,
    restarts: true,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.ask('set', 'device', 'old', '1');
      await browser.pause(12_000);
      await tab.ask('set', 'device', 'new', '1');
      await browser.restart('killed');
      const next = await browser.open();
      return [
        await next.ask('get', 'device', 'old'),
        await next.ask('get', 'device', 'new'),
      ];
    },
    expected: ['1', null],
    differs: {
      webkit: {
        expected: ['1', '1'],
        because: 'WebKit writes the device area to disk at once.',
      },
    },
  },
];
