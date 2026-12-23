import type { ContractCase } from './contract';
import { hears, journalAfterReturn, quiet } from './contract';

const LOCKS = 'https://w3c.github.io/web-locks/';
const MESSAGES = 'https://html.spec.whatwg.org/multipage/web-messaging.html';
const WORKERS = 'https://html.spec.whatwg.org/multipage/workers.html';
const NO_CRASH = {
  firefox: 'Playwright can crash a single tab only in Chromium.',
  webkit: 'Playwright can crash a single tab only in Chromium.',
};

export const COORDINATION_CASES: readonly ContractCase[] = [
  {
    id: 'locks/one-holder-in-order',
    capability: 'coordination',
    says: 'One tab holds a lock. The others get it in the order in which they asked.',
    basis: LOCKS,
    play: async (browser) => {
      const tabs = [
        await browser.open(),
        await browser.open(),
        await browser.open(),
      ];
      for (const [at, tab] of tabs.entries()) {
        await tab.ask('take', 'door', {});
        await (at === 0 ? hears(browser, tab, 2) : quiet(browser, tab));
      }
      const [first, second, third] = tabs;
      if (!first || !second || !third) return 'no tabs';
      await first.ask('release', 'door');
      const next = await hears(browser, second, 1);
      const waiting = await quiet(browser, third);
      await second.ask('release', 'door');
      return [next, waiting, await hears(browser, third, 1)];
    },
    expected: [['door: mine'], [], ['door: mine']],
  },
  {
    id: 'locks/asking-without-waiting',
    capability: 'coordination',
    says: 'Asking for a taken lock without waiting is answered at once with nothing.',
    basis: LOCKS,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await second.ask('heard');
      await first.ask('take', 'door', { ifAvailable: true });
      await hears(browser, first, 2);
      await second.ask('take', 'door', { ifAvailable: true });
      const heard = await hears(browser, second, 2);
      return [heard, await second.ask('held')];
    },
    expected: [['door: taken', 'door: over'], ['door']],
  },
  {
    id: 'locks/stopping-the-wait',
    capability: 'coordination',
    says: 'A stopped wait fails with AbortError, also when it was stopped before it began. Stopping changes nothing for somebody who holds the lock.',
    basis: LOCKS,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await Promise.all([first, second].map((tab) => tab.ask('heard')));
      await first.ask('take', 'door', {});
      const mine = await hears(browser, first, 1);
      await second.ask('take', 'door', {});
      await browser.pause(100);
      await second.ask('stop', 'door');
      const stopped = await hears(browser, second, 1);
      await second.ask('take', 'other', { isStopped: true });
      const early = await hears(browser, second, 1);
      await first.ask('stop', 'door');
      return [
        mine,
        stopped,
        early,
        await quiet(browser, first),
        await second.ask('held'),
      ];
    },
    expected: [
      ['door: mine'],
      ['door: AbortError'],
      ['other: AbortError'],
      [],
      ['door'],
    ],
  },
  ...(['close', 'leave', 'reload'] as const).map(
    (how): ContractCase => ({
      id: `locks/given-back-on-${how}`,
      capability: 'coordination',
      says: `A tab gives its locks back when it does this: ${how}.`,
      basis: LOCKS,
      play: async (browser) => {
        const [first, second] = [await browser.open(), await browser.open()];
        await Promise.all([first, second].map((tab) => tab.ask('heard')));
        await first.ask('take', 'door', {});
        await hears(browser, first, 1);
        await second.ask('take', 'door', {});
        await first[how]();
        return hears(browser, second, 1);
      },
      expected: ['door: mine'],
      ...(how === 'leave' && {
        differs: {
          chromium: {
            expected: [],
            because:
              'Chromium keeps a page that was left for a while, together with its locks.',
          },
        },
      }),
    })
  ),
  ...([false, true] as const).map(
    (ifAvailable): ContractCase => ({
      id: `locks/asking-after-a-page-was-left${ifAvailable ? '-without-waiting' : ''}`,
      capability: 'coordination',
      says: 'A page that was left does not stand in the way of somebody who asks for its lock afterwards. Asking without waiting can still find it taken.',
      basis: LOCKS,
      play: async (browser) => {
        const [first, second] = [await browser.open(), await browser.open()];
        await Promise.all([first, second].map((tab) => tab.ask('heard')));
        await first.ask('take', 'door', {});
        await hears(browser, first, 1);
        await first.leave();
        await browser.pause(500);
        await second.ask('take', 'door', { ifAvailable });
        const once = await hears(browser, second, ifAvailable ? 2 : 1);
        await browser.pause(500);
        await second.ask('take', 'door', { ifAvailable });
        return ifAvailable
          ? [once, await hears(browser, second, 2)]
          : [once, await second.ask('held')];
      },
      expected: ifAvailable
        ? [['door: mine'], ['door: taken', 'door: over']]
        : [['door: mine'], ['door']],
      ...(ifAvailable && {
        differs: {
          chromium: {
            expected: [
              ['door: taken', 'door: over'],
              ['door: taken', 'door: over'],
            ],
            because:
              'Chromium gives up a kept page only for somebody who waits for its lock.',
          },
        },
      }),
    })
  ),
  ...(['holds', 'lets go', 'waits', 'stops waiting'] as const).map(
    (how): ContractCase => ({
      id: `locks/returning-when-a-page-${how.replaceAll(' ', '-')}`,
      capability: 'coordination',
      says: `Whether a page can return, when it does this with a lock while it is left: ${how}.`,
      basis: LOCKS,
      play: async (browser) => {
        const [first, second] = [await browser.open(), await browser.open()];
        const isInLine = how === 'waits' || how === 'stops waiting';
        if (isInLine) {
          await second.ask('take', 'main', {});
          await hears(browser, second, 1);
        }
        await first.ask('take', 'main', {});
        await browser.pause(200);
        if (how === 'lets go') await first.ask('releaseWhenLeaving', 'main');
        if (how === 'stops waiting') await first.ask('stopWhenLeaving', 'main');
        await first.leave();
        await browser.pause(300);
        const journal = await journalAfterReturn(browser, {
          left: first,
          other: second,
        });
        return journal.at(-1) === 'restored' ? 'as it was' : 'a new page';
      },
      expected: 'as it was',
      differs: {
        firefox: {
          expected: 'a new page',
          because:
            'Firefox gives up a page that holds a lock or waits for one, even if it stops while it is left.',
        },
        webkit: {
          expected: 'a new page',
          because:
            'The WebKit that Playwright builds for Linux does not keep pages. Safari does.',
        },
      },
    })
  ),
  {
    id: 'locks/given-back-on-crash',
    capability: 'coordination',
    says: 'A crashed tab gives its locks back.',
    basis: LOCKS,
    cannot: NO_CRASH,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await Promise.all([first, second].map((tab) => tab.ask('heard')));
      await first.ask('take', 'door', {});
      await hears(browser, first, 1);
      await second.ask('take', 'door', {});
      await first.crash();
      return hears(browser, second, 1);
    },
    expected: ['door: mine'],
  },
  {
    id: 'channels/everybody-else-hears',
    capability: 'coordination',
    says: 'A message reaches every other channel of that name in every tab, in order, and not the one that sent it.',
    basis: MESSAGES,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await Promise.all([first, second].map((tab) => tab.ask('heard')));
      await first.ask('open', 'news', 'a');
      await first.ask('open', 'news', 'b');
      await second.ask('open', 'news', 'c');
      await second.ask('open', 'other', 'd');
      const sent = [
        await first.ask('post', 'a', { nested: [1, null] }),
        await first.ask('post', 'a', 'second'),
      ];
      return [
        sent,
        await hears(browser, first, 2),
        await hears(browser, second, 2),
        await quiet(browser, second),
      ];
    },
    expected: [
      ['sent', 'sent'],
      ['b hears {"nested":[1,null]}', 'b hears "second"'],
      ['c hears {"nested":[1,null]}', 'c hears "second"'],
      [],
    ],
  },
  {
    id: 'channels/closed-means-closed',
    capability: 'coordination',
    says: 'A closed channel hears nothing and refuses to send. What cannot be copied is refused too.',
    basis: MESSAGES,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await second.ask('heard');
      await first.ask('open', 'news', 'a');
      await second.ask('open', 'news', 'b');
      const uncopied = await first.ask('postFunction', 'a');
      await second.ask('close', 'b');
      await first.ask('post', 'a', 1);
      return [
        uncopied,
        await quiet(browser, second),
        await second.ask('post', 'b', 1),
      ];
    },
    expected: ['DataCloneError', [], 'InvalidStateError'],
  },
  {
    id: 'channels/a-goodbye-arrives',
    capability: 'coordination',
    says: 'What a page sends while it is being left still arrives.',
    basis: MESSAGES,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await second.ask('heard');
      await first.ask('open', 'news', 'a');
      await second.ask('open', 'news', 'b');
      await first.ask('postWhenLeaving', 'a');
      await first.reload();
      return hears(browser, second, 1);
    },
    expected: ['b hears "goodbye"'],
  },
  {
    id: 'workers/tabs-meet-in-a-shared-worker',
    capability: 'coordination',
    says: 'Tabs that ask for the same script and name share one worker. Another name is another worker.',
    basis: WORKERS,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await Promise.all([first, second].map((tab) => tab.ask('heard')));
      await first.ask('join', 'w', 'host', '/contract-shared-worker.js');
      const one = await hears(browser, first, 1);
      await second.ask('join', 'w', 'host', '/contract-shared-worker.js');
      const two = await hears(browser, second, 1);
      await second.ask('join', 'x', 'other', '/contract-shared-worker.js');
      const other = await hears(browser, second, 1);
      await second.ask('tell', 'w', 'hello');
      return [one, two, other, await hears(browser, first, 1)];
    },
    expected: [
      ['w: visit 1'],
      ['w: visit 2'],
      ['x: visit 1'],
      ['w: said hello'],
    ],
  },
  {
    id: 'workers/a-shared-worker-ends-with-its-last-tab',
    capability: 'coordination',
    says: 'A shared worker outlives the tab that started it and ends some time after its last tab.',
    basis: WORKERS,
    play: async (browser) => {
      const [first, second] = [await browser.open(), await browser.open()];
      await second.ask('heard');
      await first.ask('join', 'w', 'host', '/contract-shared-worker.js');
      await second.ask('join', 'w', 'host', '/contract-shared-worker.js');
      await hears(browser, second, 1);
      await first.close();
      const third = await browser.open();
      await third.ask('heard');
      await third.ask('join', 'w', 'host', '/contract-shared-worker.js');
      const kept = await hears(browser, third, 1);
      await second.close();
      await third.close();
      await browser.pause(1_500);
      const last = await browser.open();
      await last.ask('heard');
      await last.ask('join', 'w', 'host', '/contract-shared-worker.js');
      return [kept, await hears(browser, last, 1)];
    },
    expected: [['w: visit 3'], ['w: visit 1']],
  },
  ...(['leavePort', 'close'] as const).map(
    (how): ContractCase => ({
      id: `workers/nobody-hears-a-port-end-on-${how === 'close' ? 'close' : 'request'}`,
      capability: 'coordination',
      says: 'No browser tells the other end of a message port that it was closed. Whoever needs to know has to find out another way.',
      basis: `${MESSAGES}#dom-messageport-close`,
      play: async (browser) => {
        const [first, second] = [await browser.open(), await browser.open()];
        await second.ask('heard');
        await first.ask('join', 'w', 'host', '/contract-shared-worker.js');
        await second.ask('join', 'w', 'host', '/contract-shared-worker.js');
        await hears(browser, second, 1);
        if (how === 'close') await first.close();
        else await first.ask('leavePort', 'w');
        await browser.pause(400);
        return second.ask('heard');
      },
      expected: [],
    })
  ),
  {
    id: 'workers/a-missing-script-is-reported',
    capability: 'coordination',
    says: 'A worker whose script cannot be loaded reports an error to the page.',
    basis: WORKERS,
    play: async (browser) => {
      const tab = await browser.open();
      await tab.ask('heard');
      await tab.ask('start', 'own', '/missing.js');
      const own = await hears(browser, tab, 1);
      await tab.ask('join', 'shared', 'host', '/missing.js');
      return [own, await hears(browser, tab, 1)];
    },
    expected: [['own: failed'], ['shared: failed']],
  },
];
