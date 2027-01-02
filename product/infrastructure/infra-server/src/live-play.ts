/** The part of a browser the check needs. */
export type LivePage = {
  readonly open: (path: string) => Promise<void>;
  readonly reload: () => Promise<void>;
  readonly run: (script: string) => Promise<unknown>;
};
export type LiveTime = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};
export type Problem = {
  readonly visit: string;
  readonly kind: 'crash' | 'stuck';
  readonly detail: string;
};
export type Part = 'games' | 'places';

const STEP_MS = 10_000;
const POLL_MS = 50;
const SETTLE_MS = 500;
/** How long a person looks at the first screen before choosing something. */
const READY_MS = 3000;
/** Long enough for an opponent's first move. */
const PLAY_MS = 1500;
const GAME = 'space-game-option-';
const MAX_LISTED = 60;
const TEST_ID = /^[a-z0-9-]{1,80}$/;

/** Runs before the app, and hears what the app's own crash reports hear. */
export const HEAR_CRASHES = `(() => {
  const heard = [];
  Object.defineProperty(window, '__heardCrashes', { value: heard });
  const keep = (error) => {
    if (heard.length < 5)
      heard.push(String(error?.stack ?? error?.message ?? error).slice(0, 1500));
  };
  addEventListener('error', (event) => {
    if (event instanceof ErrorEvent && !/ResizeObserver/.test(event.message))
      keep(event.error ?? event.message);
  });
  addEventListener('unhandledrejection', (event) => keep(event.reason));
  document.addEventListener('product-crash', (event) => keep(event.detail));
})()`;

const CRASHES = 'JSON.stringify(window.__heardCrashes ?? [])';
const SHOWN =
  '[...document.querySelectorAll("[data-testid]")].filter((e) => e.getBoundingClientRect().height > 0 && !e.disabled)';
const IDS = `JSON.stringify([...new Set(${SHOWN}.map((e) => e.dataset.testid))])`;

function quoted(testId: string): string {
  if (!TEST_ID.test(testId)) throw new Error(`Unexpected test id ${testId}`);
  return JSON.stringify(testId);
}

const element = (testId: string): string =>
  `${SHOWN}.find((e) => e.dataset.testid === ${quoted(testId)})`;
const shows = (testId: string): string => `(${element(testId)} !== undefined)`;

function texts(value: unknown): readonly string[] {
  const list: unknown = JSON.parse(String(value));
  return Array.isArray(list) ? list.map(String) : [];
}

class Stuck extends Error {}

function visitor(page: LivePage, time: LiveTime) {
  const until = async (script: string, what: string): Promise<void> => {
    const deadline = time.now() + STEP_MS;
    while ((await page.run(script)) !== true) {
      if ((await page.run('window.__heardCrashes?.length > 0')) === true)
        throw new Stuck(`crashed before it could ${what}`);
      if (time.now() > deadline) throw new Stuck(`could not ${what}`);
      await time.sleep(POLL_MS);
    }
  };
  const see = (testId: string) => until(shows(testId), `see ${testId}`);
  const choose = (testId: string) =>
    until(
      `(() => { const e = ${element(testId)}; e?.click(); return e !== undefined; })()`,
      `choose ${testId}`
    );
  const choices = async (prefix: string): Promise<readonly string[]> => {
    const ids = texts(await page.run(IDS)).filter(
      (id) => id.startsWith(prefix) && TEST_ID.test(id)
    );
    if (ids.length === 0) throw new Stuck(`found no ${prefix} choices`);
    return ids.slice(0, MAX_LISTED);
  };
  const leave = (testId: string) =>
    until(`!${shows(testId)}`, `leave ${testId}`);
  const shown = async (testId: string): Promise<boolean> =>
    (await page.run(shows(testId))) === true;
  return { see, choose, choices, leave, shown };
}
type Visitor = ReturnType<typeof visitor>;

/**
 * Opens what people open right after a release. It stays in one page, as a
 * person does, and starts over from a fresh one only after a problem. The lists
 * of games and places come from the app, so new ones are included.
 */
export async function playLive(
  page: LivePage,
  time: LiveTime,
  part: Part
): Promise<{
  readonly visits: readonly string[];
  readonly problems: readonly Problem[];
}> {
  const app = visitor(page, time);
  const visits: string[] = [];
  const problems: Problem[] = [];
  let ready = false;

  const openSpace = async (): Promise<void> => {
    await page.open('/');
    await app.see('space-start');
    await time.sleep(READY_MS);
    await app.choose('space-start');
    await app.see('space-modes');
  };
  const attempt = async (
    steps: () => Promise<void>
  ): Promise<Omit<Problem, 'visit'> | undefined> => {
    let stuck: string | undefined;
    try {
      if (!ready) await openSpace();
      await steps();
      await time.sleep(SETTLE_MS);
    } catch (error) {
      if (!(error instanceof Stuck)) throw error;
      stuck = error.message;
    }
    const [crash] = texts(await page.run(CRASHES));
    ready = crash === undefined && stuck === undefined;
    if (crash !== undefined) return { kind: 'crash', detail: crash };
    return stuck === undefined ? undefined : { kind: 'stuck', detail: stuck };
  };
  const visit = async (name: string, steps: () => Promise<void>) => {
    visits.push(name);
    const first = await attempt(steps);
    // A slow moment can look stuck. A crash is never given a second chance.
    const problem = first?.kind === 'stuck' ? await attempt(steps) : first;
    if (problem) problems.push({ visit: name, ...problem });
  };
  const backTo = async (testId: string): Promise<void> => {
    await app.choose('nav-back');
    await app.see(testId);
  };
  const endGame = async (): Promise<void> => {
    await app.choose('nav-back');
    await time.sleep(SETTLE_MS);
    if (await app.shown('game-back-confirm'))
      await app.choose('game-back-confirm');
    await app.leave('game-back-confirm');
    await time.sleep(SETTLE_MS);
    // An ended game leaves its setup open.
    if (!(await app.shown('space-modes'))) await backTo('space-modes');
  };

  if (part === 'games') {
    let games: readonly string[] = [];
    await visit('the list of games', async () => {
      await app.choose('space-mode-vs-bot');
      await app.choose('space-game-select');
      await app.see('space-game-option-chess');
      games = await app.choices(GAME);
      await app.choose('space-game-option-chess');
      await backTo('space-modes');
    });
    for (const game of games)
      await visit(`a game of ${game.slice(GAME.length)}`, async () => {
        await app.choose('space-mode-vs-bot');
        await app.choose('space-game-select');
        await app.choose(game);
        await app.choose('game-session-start');
        // Some games show a board here and some ask for a setup first.
        await app.leave('play-bots-mode');
        await app.see('game-session-content');
        await time.sleep(PLAY_MS);
        await endGame();
      });
    return { visits, problems };
  }

  let modes: readonly string[] = [];
  await visit('a new space', async () => {
    modes = await app.choices('space-mode-');
  });
  for (const mode of modes)
    await visit(mode, async () => {
      await app.choose(mode);
      await time.sleep(SETTLE_MS);
      await backTo('space-modes');
    });
  await visit('the space after a reload', async () => {
    await page.reload();
    await app.see('space-modes');
  });
  await visit('the other tabs', async () => {
    await app.choose('space-back-to-spaces');
    await app.see('space-start');
    for (const tab of await app.choices('tab-')) {
      await app.choose(tab);
      await time.sleep(SETTLE_MS);
    }
  });
  return { visits, problems };
}
