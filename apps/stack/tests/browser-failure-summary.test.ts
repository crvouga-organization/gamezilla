import { expect, test } from 'bun:test';
import {
  browserFailureLog,
  browserFailureSummary,
  captureBrowserStorageEvidence,
  readBrowserStorageEvidence,
} from '@apps/stack/browser-failure-summary';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { BROWSER_STARTUP_STAGES } from '@product/app-env-client/browser-identity';

import * as z from 'zod';

const summarySchema = z.object({
  text: z.string(),
  waiting: z.string().optional(),
});

function parseSummary(html: string) {
  return summarySchema.parse(JSON.parse(browserFailureSummary(html)));
}

const ACCOUNT = 'a63ba7ed-145a-4b8c-8161-eed141a55334';
const DEVICE = 'd0228b57-28c8-4971-93cd-a3e70f62ab83';
const STARTUP = { read: () => '', stages: BROWSER_STARTUP_STAGES };

test('failure evidence retains pending boot stages without copying arbitrary diagnostic values', async () => {
  const { timers } = createHarnessClock();
  const result = await captureBrowserStorageEvidence({
    pathname: '/',
    readIdentity: () => null,
    startup: {
      read: () =>
        'session.token=secret\nstartup.pending=db.migrate,secret,client.boot.pool,db.migrate',
      stages: BROWSER_STARTUP_STAGES,
    },
    directories: async () => (async function* () {})(),
    timers,
  });
  expect(JSON.parse(result)).toHaveProperty('pendingStartup', [
    'client.boot.pool',
    'db.migrate',
  ]);
  expect(result).not.toContain('secret');
});

// regression: offline-space-failure-missing-storage-evidence
test('offline failure evidence retains bounded identity and database names without authentication secrets', async () => {
  const { clock, timers } = createHarnessClock();
  const readKeys: string[] = [];
  const stored: Record<string, string> = {
    lastLocalAccountId: ACCOUNT,
    deviceId: DEVICE,
    sessionToken: 'secret-bearer',
    unrelated: 'private-value',
  };
  const result = await captureBrowserStorageEvidence({
    pathname: `/space/${'x'.repeat(300)}`,
    startup: STARTUP,
    readIdentity: (key) => {
      readKeys.push(key);
      return stored[key] ?? null;
    },
    directories: async () =>
      (async function* () {
        yield ['secret-bearer', { kind: 'directory' }] as const;
        for (let index = 0; index < 20; index++)
          yield [
            `user_${index.toString(16).padStart(12, '0')}`,
            { kind: 'directory' },
          ] as const;
      })(),
    timers,
  });
  const state = JSON.parse(result);
  expect(state).toMatchObject({
    pathname: `/space/${'x'.repeat(249)}`,
    accountId: ACCOUNT,
    deviceId: DEVICE,
    opfs: 'available',
  });
  expect(state).toHaveProperty(
    'databases',
    Array.from(
      { length: 8 },
      (_, index) => `user_${index.toString(16).padStart(12, '0')}`
    )
  );
  expect(readKeys).toEqual(['lastLocalAccountId', 'deviceId']);
  expect(result).not.toContain('secret-bearer');
  expect(result).not.toContain('private-value');
  expect(result.length).toBeLessThan(1_000);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('unavailable or stalled browser storage cannot mask the original failure', async () => {
  const { clock, timers } = createHarnessClock();
  const unavailable = await captureBrowserStorageEvidence({
    pathname: '/space/one',
    startup: STARTUP,
    readIdentity: () => {
      throw new Error('secret-token');
    },
    directories: async () => {
      throw new Error('secret-token');
    },
    timers,
  });
  expect(JSON.parse(unavailable)).toEqual({
    pathname: '/space/one',
    accountId: null,
    deviceId: null,
    databases: [],
    opfs: 'unavailable',
    pendingStartup: [],
  });
  const stalled = captureBrowserStorageEvidence({
    pathname: '/',
    startup: STARTUP,
    readIdentity: () => 'not-an-id-secret',
    directories: () => new Promise(() => {}),
    timers,
  });
  clock.advance(1_000);
  expect(JSON.parse(await stalled)).toMatchObject({
    accountId: null,
    deviceId: null,
    opfs: 'timeout',
  });
  const parked = readBrowserStorageEvidence(
    () => new Promise(() => {}),
    timers
  );
  clock.advance(1_500);
  expect(await parked).toBe('timeout');
  expect(
    await readBrowserStorageEvidence(async () => {
      throw new Error('secret-token');
    }, timers)
  ).toBe('unavailable');
  expect(clock.pendingOneShotCount()).toBe(0);
});

// regression: journey-failure-screen-truncated
test('a bounded CI log tail retains both device screens after transport evidence', () => {
  const host = 'browser failure state (host): content-author';
  const peer = 'browser failure state (peer): puzzle-content-edition';
  const transport = Array.from(
    { length: 120 },
    (_, index) => `request ${index}: ${'SQL evidence '.repeat(100)}`
  ).join('\n');
  const log = browserFailureLog([transport, transport], [host, peer]);
  const retained = log.slice(-2000);
  expect(retained).toContain(host);
  expect(retained).toContain(peer);
  expect(log).toContain(transport);
});

test('browserFailureSummary extracts screen, controls, waiting copy, and visible text without script or style bodies', () => {
  const html = [
    '<!doctype html><html><head>',
    '<meta charset="utf-8">',
    '<style>body { display: none; }</style>',
    '<script>window.__secret = "inline-script";</script>',
    '</head><body>',
    '<main data-screen="play" data-other="ignored">',
    '<button data-testid="multiplayer-find" data-phase="idle" data-can-move="true" class="primary">Find match</button>',
    '<button data-testid="multiplayer-board-a1">a1</button>',
    '<button data-testid="multiplayer-rating-1500">1500</button>',
    '<button data-testid="multiplayer-time-control-blitz">Blitz</button>',
    '<p data-testid="multiplayer-waiting">Searching <span data-testid="multiplayer-waiting-seconds">5s</span><br>for opponent</p>',
    '<svg><path d="M0 0"/><script/>After svg</svg>',
    '<!-- hidden comment -->',
    '<input type="text">',
    '</main></body></html>',
  ].join('');

  const summary = JSON.parse(browserFailureSummary(html));
  expect(summary).toEqual({
    screen: 'play',
    controls: [
      [
        'data-testid="multiplayer-find"',
        'data-phase="idle"',
        'data-can-move="true"',
      ],
      ['data-testid="multiplayer-waiting"'],
      ['data-testid="multiplayer-waiting-seconds"'],
    ],
    waiting: 'Searching 5s for opponent',
    text: 'Find match a1 1500 Blitz Searching 5s for opponent After svg',
  });
});

test('browserFailureSummary strips malformed and nested script or style markup without reconstituting tags', () => {
  const samples = [
    '<div><scr<script></script>ipt>alert(1)</script>Visible</div>',
    '<div><<script></script>script>alert(1)</div>',
    '<div><script>alert(1)</script >Visible</div>',
    '<div><script>alert(1)</script\t\n>Visible</div>',
    '<div><STYLE>.secret { color: red; }</STYLE >Visible</div>',
    '<div>Visible<script>unclosed()',
  ];

  for (const html of samples) {
    const summary = parseSummary(html);
    expect(summary.text.toLowerCase()).not.toContain('<script');
    expect(summary.text.toLowerCase()).not.toContain('<style');
  }

  expect(
    parseSummary(
      '<div><script>alert(1)</script >Visible<style>.x{}</style >Tail</div>'
    ).text
  ).toBe('Visible Tail');

  const waitingWithScript = parseSummary(
    '<p data-testid="multiplayer-waiting">Waiting <script>secret()</script><span>now</span></p>'
  );
  expect(waitingWithScript.waiting).toBe('Waiting now');
  expect(waitingWithScript.text).toBe('Waiting now');

  const longText = parseSummary(`<div>${'a'.repeat(2500)}END</div>`).text;
  expect(longText.length).toBe(2000);
  expect(longText.endsWith('END')).toBe(true);
});
