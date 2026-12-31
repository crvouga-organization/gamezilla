import type { ContractCase } from './contract';
import { becomes, hears, journalAfterReturn } from './contract';

const HTML = 'https://html.spec.whatwg.org/multipage/browsing-the-web.html';
const LIFECYCLE = 'https://wicg.github.io/page-lifecycle/';
const RESTORED = 'shown,shown,leave may return,hidden,visible,restored';
const RELOADED = 'shown,shown,leave,hidden,shown';
const CUT_OFF =
  'Firefox stops the script of a page that is reloaded or closed. A listener that is running then may not finish.';
const NO_FREEZE = {
  firefox: 'Only Chromium lets a test hide or freeze a tab.',
  webkit: 'Only Chromium lets a test hide or freeze a tab.',
};

export const LIFECYCLE_CASES: readonly ContractCase[] = [
  {
    id: 'lifecycle/what-a-browser-offers',
    capability: 'lifecycle',
    says: 'What the browser has: this decides which way of sharing the database the app takes.',
    basis: LIFECYCLE,
    play: async (browser) => (await browser.open()).ask('has'),
    expected: {
      sharedWorkers: true,
      locks: true,
      channels: true,
      announcesFreezing: false,
      originFiles: true,
    },
    differs: {
      chromium: {
        expected: {
          sharedWorkers: true,
          locks: true,
          channels: true,
          announcesFreezing: true,
          originFiles: true,
        },
        because: 'Only Chromium announces that it freezes a page.',
      },
      webkit: {
        expected: {
          sharedWorkers: true,
          locks: true,
          channels: true,
          announcesFreezing: false,
          originFiles: false,
        },
        because:
          'The WebKit that Playwright builds for Linux has no private files. Safari has them.',
      },
    },
  },
  {
    id: 'lifecycle/a-reload-leaves-first',
    capability: 'lifecycle',
    says: 'A page is told that it is left and becomes hidden before the next one starts.',
    basis: HTML,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.reload();
      return tab.ask('journal');
    },
    expected: 'shown,leave,hidden,shown',
    differs: {
      firefox: {
        expected: 'shown,hidden,shown',
        or: ['shown,leave,hidden,shown', 'shown,leave,shown'],
        because: CUT_OFF,
      },
    },
  },
  {
    id: 'lifecycle/closing-leaves',
    capability: 'lifecycle',
    says: 'A page whose tab is closed is told that it is left.',
    basis: HTML,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await first.close();
      await browser.pause(300);
      return second.ask('journal');
    },
    expected: 'shown,shown,leave,hidden',
    differs: {
      firefox: {
        expected: 'shown,shown,hidden',
        or: ['shown,shown,leave,hidden'],
        because: CUT_OFF,
      },
    },
  },
  {
    id: 'lifecycle/going-back-loads-or-restores',
    capability: 'lifecycle',
    says: 'Going back shows either the page as it was left or a new one. A page says before it is left whether it may return.',
    basis: HTML,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await first.leave();
      const journal = await journalAfterReturn(browser, {
        left: first,
        other: second,
      });
      return journal.join(',');
    },
    expected: RESTORED,
    differs: {
      chromium: {
        expected:
          'shown,shown,leave may return,hidden,freeze,resume,visible,restored',
        because: 'Chromium freezes a page that it keeps.',
      },
      firefox: {
        expected: RESTORED,
        or: [RELOADED],
        because:
          'Firefox can decline to cache a page. Both pagehide and pageshow then report persisted as false.',
      },
      webkit: {
        expected: RELOADED,
        because:
          'The WebKit that Playwright builds for Linux does not keep pages. Safari does.',
      },
    },
  },
  {
    id: 'lifecycle/a-tab-in-the-background-is-hidden',
    capability: 'lifecycle',
    says: 'A tab in the background is told that it is hidden, and later that it is visible again.',
    basis: `${HTML}#page-visibility`,
    cannot: NO_FREEZE,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.hide();
      const hidden = await becomes(browser, () => tab.ask('isHidden'), true);
      await tab.show();
      const shown = await becomes(browser, () => tab.ask('isHidden'), false);
      return [hidden, shown, await tab.ask('journal')];
    },
    expected: [true, false, 'shown,hidden,visible'],
  },
  {
    id: 'lifecycle/hidden-timers-wait-for-the-second',
    capability: 'lifecycle',
    says: 'The timers of a hidden tab run at most once a second.',
    basis:
      'https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html',
    cannot: NO_FREEZE,
    play: async (browser) => {
      const tab = await browser.open();
      const shown = await tab.ask('paceOfTimers');
      await tab.hide();
      await becomes(browser, () => tab.ask('isHidden'), true);
      return [shown, await tab.ask('paceOfTimers')];
    },
    expected: ['at once', 'once a second'],
  },
  {
    id: 'lifecycle/a-frozen-tab-stops',
    capability: 'lifecycle',
    says: 'A frozen tab is told, keeps its locks, and its timers wait until it goes on. Messages can still arrive.',
    basis: LIFECYCLE,
    cannot: NO_FREEZE,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await first.ask('open', 'news', 'a');
      await second.ask('open', 'news', 'b');
      await first.ask('heard');
      await first.ask('take', 'door', {});
      await hears(browser, first, 1);
      await first.hide();
      await becomes(browser, () => first.ask('isHidden'), true);
      await first.ask('remind', 100);
      await first.freeze();
      await browser.pause(200);
      await second.ask('heard');
      await second.ask('post', 'b', 'while frozen');
      await second.ask('take', 'door', { ifAvailable: true });
      const door = await hears(browser, second, 2);
      await browser.pause(2_000);
      const during = await first.ask('heard');
      await first.thaw();
      return [
        door,
        Array.isArray(during) ? during.toSorted() : during,
        await hears(browser, first, 2),
      ];
    },
    expected: [
      ['door: taken', 'door: over'],
      ['a hears "while frozen"', 'freeze', 'hidden'],
      ['resume', 'reminded'],
    ],
  },
  {
    id: 'lifecycle/timers-that-start-timers-are-held-back',
    capability: 'lifecycle',
    says: 'A chain of timers without a delay is held back to four milliseconds each after the first few.',
    basis:
      'https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html',
    play: async (browser) => (await browser.open()).ask('paceOfNestedTimers'),
    expected: 'held back',
    differs: {
      webkit: {
        expected: 'at once',
        or: ['held back'],
        because: 'WebKit holds such timers back for a shorter time.',
      },
    },
  },
  {
    id: 'lifecycle/turns-in-order',
    capability: 'lifecycle',
    says: 'Timers run in the order of their time and of their start, and microtasks before the next timer.',
    basis:
      'https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html',
    play: async (browser) => (await browser.open()).ask('orderOfTurns'),
    expected: [
      'now',
      'microtask',
      'timer 0',
      'microtask of timer 0',
      'second timer 0',
      'negative timer',
      'timer 5',
    ],
  },
];
