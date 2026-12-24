import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { ContractBrowser, ContractCase, ContractTab } from './contract';
import { becomes, hears } from './contract';

const STANDARD = 'https://fs.spec.whatwg.org/';
const NO_FILES = {
  webkit:
    'The WebKit that Playwright builds for Linux has no private files. Safari has them.',
};

async function withWorker(
  browser: ContractBrowser,
  id = 'worker'
): Promise<ContractTab> {
  const tab = await browser.open();
  await startIn(browser, tab, id);
  return tab;
}

async function startIn(
  browser: ContractBrowser,
  tab: ContractTab,
  id: string
): Promise<void> {
  await tab.ask('heard');
  await tab.ask('start', id, '/contract-worker.js');
  await hears(browser, tab, 1);
}

function fileCase(
  how: Pick<ContractCase, 'id' | 'says' | 'expected' | 'differs'> & {
    readonly steps: JsonValue;
  }
): ContractCase {
  return {
    id: how.id,
    says: how.says,
    expected: how.expected,
    ...(how.differs === undefined ? {} : { differs: how.differs }),
    capability: 'files',
    basis: STANDARD,
    cannot: NO_FILES,
    play: async (browser) =>
      (await withWorker(browser)).ask('files', 'worker', how.steps),
  };
}

export const FILE_CASES: readonly ContractCase[] = [
  fileCase({
    id: 'files/one-handle-at-a-time',
    says: 'A file has at most one exclusive handle. The next one is refused until the first is closed.',
    steps: [
      ['file', 'a', true],
      ['hold', 'a', '1'],
      ['hold', 'a', '2'],
      ['let go', '1'],
      ['let go', '1'],
      ['hold', 'a', '2'],
    ],
    expected: [
      'there',
      'held',
      'NoModificationAllowedError',
      'free',
      'free',
      'held',
    ],
  }),
  fileCase({
    id: 'files/reads-and-writes-at-a-place',
    says: 'Without a place, reading and writing go on where the last one ended. Gaps are filled with zeros.',
    steps: [
      ['file', 'a', true],
      ['hold', 'a', '1'],
      ['write', '1', 'abc'],
      ['write', '1', 'def'],
      ['read', '1', 10],
      ['read', '1', 10, 0],
      ['write', '1', 'z', 8],
      ['size', '1'],
      ['read', '1', 4, 5],
      ['read', '1', 4, 50],
    ],
    expected: ['there', 'held', 3, 3, '0:', '6:abcdef', 1, 9, '4:f__z', '0:'],
  }),
  fileCase({
    id: 'files/cutting-moves-the-end',
    says: 'Cutting a file shortens it or fills it with zeros, and never leaves the place behind the end.',
    steps: [
      ['file', 'a', true],
      ['hold', 'a', '1'],
      ['write', '1', 'abcdef'],
      ['cut', '1', 2],
      ['write', '1', 'z'],
      ['read', '1', 9, 0],
      ['cut', '1', 5],
      ['read', '1', 9, 0],
      ['flush', '1'],
    ],
    expected: [
      'there',
      'held',
      6,
      'cut',
      1,
      '3:abz',
      'cut',
      '5:abz__',
      'flushed',
    ],
  }),
  fileCase({
    id: 'files/a-closed-handle-is-refused',
    says: 'A closed handle refuses everything except being closed again.',
    steps: [
      ['file', 'a', true],
      ['hold', 'a', '1'],
      ['let go', '1'],
      ['write', '1', 'a'],
      ['read', '1', 1],
      ['size', '1'],
      ['flush', '1'],
      ['cut', '1', 0],
    ],
    expected: [
      'there',
      'held',
      'free',
      'InvalidStateError',
      'InvalidStateError',
      'InvalidStateError',
      'InvalidStateError',
      'InvalidStateError',
    ],
  }),
  fileCase({
    id: 'files/names-say-what-is-missing',
    says: 'Something missing is not found, a folder is no file, and a folder with content is removed only on demand.',
    steps: [
      ['file', 'nothing', false],
      ['folder', 'nothing', false],
      ['remove', 'nothing', false],
      ['folder', 'box', true],
      ['file', 'box/a', true],
      ['file', 'box', true],
      ['folder', 'box/a', true],
      ['list', ''],
      ['list', 'box'],
      ['remove', 'box', false],
      ['remove', 'box', true],
      ['list', ''],
    ],
    expected: [
      'NotFoundError',
      'NotFoundError',
      'NotFoundError',
      'there',
      'there',
      'TypeMismatchError',
      'TypeMismatchError',
      ['directory box'],
      ['file a'],
      'InvalidModificationError',
      'removed',
      [],
    ],
  }),
  fileCase({
    id: 'files/a-pointer-to-a-removed-file-finds-nothing',
    says: 'Whoever still points at a file finds nothing once its folder is removed, and finds the new file made in its place.',
    steps: [
      ['folder', 'box', true],
      ['file', 'box/a', true],
      ['point at', 'box/a', 'p'],
      ['remove', 'box', true],
      ['hold known', 'p'],
      ['make beside known', 'p', 'b'],
      ['folder', 'box', true],
      ['file', 'box/a', true],
      ['hold known', 'p'],
    ],
    expected: [
      'there',
      'there',
      'known',
      'removed',
      'NotFoundError',
      'NotFoundError',
      'there',
      'there',
      'held',
    ],
    differs: {
      firefox: {
        expected: [
          'there',
          'there',
          'known',
          'removed',
          'NotFoundError',
          'UnknownError',
          'there',
          'there',
          'held',
        ],
        because:
          'Firefox names the failure to make a file in a removed folder an unknown error. The standard says not found.',
      },
    },
  }),
  fileCase({
    id: 'files/an-open-file-is-not-removed',
    says: 'A file with an exclusive handle cannot be removed, and neither can its folder.',
    steps: [
      ['folder', 'box', true],
      ['file', 'box/a', true],
      ['hold', 'box/a', '1'],
      ['remove', 'box/a', false],
      ['remove', 'box', true],
      ['read', '1', 1],
      ['let go', '1'],
      ['remove', 'box', true],
    ],
    expected: [
      'there',
      'there',
      'held',
      'NoModificationAllowedError',
      'NoModificationAllowedError',
      '0:',
      'free',
      'removed',
    ],
  }),
  {
    id: 'files/an-ended-worker-lets-go',
    capability: 'files',
    says: 'The handles of an ended worker are released some time later, and what it wrote stays.',
    basis: STANDARD,
    cannot: NO_FILES,
    play: async (browser) => {
      const tab = await withWorker(browser, 'first');
      await tab.ask('files', 'first', [
        ['file', 'a', true],
        ['hold', 'a', '1'],
        ['write', '1', 'written'],
      ]);
      await tab.ask('terminate', 'first');
      await startIn(browser, tab, 'second');
      const again = () => tab.ask('files', 'second', [['hold', 'a', '1']]);
      return [
        await becomes(browser, again, ['held']),
        await tab.ask('files', 'second', [['read', '1', 9, 0]]),
      ];
    },
    expected: [['held'], ['7:written']],
  },
  {
    id: 'files/a-closed-tab-lets-go',
    capability: 'files',
    says: 'Closing a tab ends its workers and releases their handles.',
    basis: STANDARD,
    cannot: NO_FILES,
    play: async (browser) => {
      const first = await withWorker(browser);
      const second = await withWorker(browser);
      await first.ask('files', 'worker', [
        ['file', 'a', true],
        ['hold', 'a', '1'],
      ]);
      const refused = await second.ask('files', 'worker', [['hold', 'a', '1']]);
      await first.close();
      const again = () => second.ask('files', 'worker', [['hold', 'a', '1']]);
      return [refused, await becomes(browser, again, ['held'])];
    },
    expected: [['NoModificationAllowedError'], ['held']],
  },
  {
    id: 'files/a-killed-browser-keeps-what-was-written',
    capability: 'files',
    says: 'What was written to a private file is there after the browser was killed, flushed or not.',
    basis: STANDARD,
    cannot: NO_FILES,
    restarts: true,
    play: async (browser) => {
      const tab = await withWorker(browser);
      await tab.ask('files', 'worker', [
        ['file', 'a', true],
        ['hold', 'a', '1'],
        ['write', '1', 'one'],
        ['flush', '1'],
        ['write', '1', 'two'],
      ]);
      await browser.restart('killed');
      const next = await withWorker(browser);
      return next.ask('files', 'worker', [
        ['hold', 'a', '1'],
        ['read', '1', 9, 0],
      ]);
    },
    expected: ['held', '6:onetwo'],
  },
];
