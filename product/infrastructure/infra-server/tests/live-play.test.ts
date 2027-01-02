import { expect, test } from 'bun:test';
import {
  type LivePage,
  type Part,
  playLive,
} from '@product/infra-server/live-play';
import { workflowJobs } from './workflow-jobs.ts';

type Screen = Readonly<Record<string, string>>;

/** Each screen maps a choice to the screen it opens. */
const APP: Readonly<Record<string, Screen>> = {
  home: { 'space-start': 'modes', 'tab-spaces': 'home', 'tab-search': 'home' },
  modes: {
    'space-modes': 'modes',
    'space-back-to-spaces': 'home',
    'space-mode-vs-bot': 'setup',
    'space-mode-study': 'study',
  },
  study: { 'nav-back': 'modes' },
  setup: {
    'nav-back': 'modes',
    'play-bots-mode': 'setup',
    'space-game-select': 'list',
  },
  list: {
    'play-bots-mode': 'list',
    'nav-back': 'modes',
    'space-game-option-chess': 'list',
    'space-game-option-pong': 'list',
    'game-session-start': 'game',
  },
  game: { 'game-session-content': 'game', 'nav-back': 'asked' },
  asked: { 'game-back-confirm': 'setup' },
};

function fakeApp(
  options: {
    readonly crashAt?: string;
    readonly deadUntil?: Readonly<Record<string, number>>;
  } = {}
) {
  let at = 'home';
  let heard: string[] = [];
  let now = 0;
  const chosen: string[] = [];
  const opened: number[] = [];
  const document = {
    querySelectorAll: () =>
      Object.entries(APP[at] ?? {})
        .filter(([id]) => now >= (options.deadUntil?.[id] ?? 0))
        .map(([id, next]) => ({
          dataset: { testid: id },
          getBoundingClientRect: () => ({ height: 10 }),
          click: () => {
            chosen.push(id);
            at = next;
            if (id === options.crashAt) heard.push(`TypeError at ${id}`);
          },
        })),
  };
  const page: LivePage = {
    open: () => {
      at = 'home';
      heard = [];
      opened.push(now);
      return Promise.resolve();
    },
    reload: () => Promise.resolve(),
    run: (script) =>
      Promise.resolve(
        new Function('document', 'window', `return ${script}`)(document, {
          __heardCrashes: heard,
        })
      ),
  };
  const time = {
    now: () => now,
    sleep: (ms: number) => {
      now += ms;
      return Promise.resolve();
    },
  };
  const play = (part: Part) => playLive(page, time, part);
  return { play, chosen, opened };
}

test('every game the app lists is started and left again', async () => {
  const app = fakeApp();
  const { visits, problems } = await app.play('games');
  expect(problems).toEqual([]);
  expect(visits).toEqual([
    'the list of games',
    'a game of chess',
    'a game of pong',
  ]);
  expect(app.chosen.filter((id) => id === 'game-session-start')).toHaveLength(
    2
  );
  // One page is enough while nothing goes wrong.
  expect(app.opened).toHaveLength(1);
});

test('every place the app lists is opened', async () => {
  const app = fakeApp();
  const { visits, problems } = await app.play('places');
  expect(problems).toEqual([]);
  expect(visits).toContain('space-mode-study');
  expect(app.chosen).toContain('tab-search');
});

test('a crash is reported once, and the rest is still checked', async () => {
  const app = fakeApp({ crashAt: 'space-mode-study' });
  const { visits, problems } = await app.play('places');
  expect(problems).toEqual([
    {
      visit: 'space-mode-study',
      kind: 'crash',
      detail: 'TypeError at space-mode-study',
    },
  ]);
  expect(visits.at(-1)).toBe('the other tabs');
  expect(app.opened).toHaveLength(2);
});

test('a slow moment gets a second chance and a dead button does not pass', async () => {
  const slow = await fakeApp({ deadUntil: { 'space-start': 12_000 } }).play(
    'places'
  );
  expect(slow.problems).toEqual([]);
  const dead = await fakeApp({
    deadUntil: { 'game-session-start': Infinity },
  }).play('games');
  expect(dead.problems).toEqual(
    ['chess', 'pong'].map((game) => ({
      visit: `a game of ${game}`,
      kind: 'stuck' as const,
      detail: 'could not choose game-session-start',
    }))
  );
});

test('the check can neither hold up a release nor undo one', () => {
  const jobs = workflowJobs('verify-live-play.yml');
  expect(Object.keys(jobs)).toEqual(['live-play']);
  expect(JSON.stringify(jobs)).not.toMatch(
    /unhealthy|repair-|CLOUDFLARE|environment/
  );
});
