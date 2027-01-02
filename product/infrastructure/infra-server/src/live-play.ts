/** The live app in a browser, by the test ids a person could choose. */
export type LiveApp = {
  readonly open: () => Promise<void>;
  readonly reload: () => Promise<void>;
  readonly shown: () => Promise<readonly string[]>;
  /** False when it is not there to choose. */
  readonly choose: (testId: string) => Promise<boolean>;
  /** What crashed since the page was opened. */
  readonly crashes: () => Promise<readonly string[]>;
};
export type LiveTime = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};
type Trouble = {
  readonly kind: 'crash' | 'stuck';
  readonly detail: string;
};
export type Problem = Trouble & { readonly visit: string };
export type Played = {
  readonly visits: readonly string[];
  readonly problems: readonly Problem[];
};

const STEP_MS = 10_000;
const POLL_MS = 50;
const SETTLE_MS = 500;
/** How long a person looks at the first screen before choosing something. */
const READY_MS = 3000;
/** Long enough for an opponent's first move. */
const PLAY_MS = 1500;
const GAME = 'space-game-option-';

const STUCK = 'Stuck';
const stuckError = (what: string): Error =>
  Object.assign(new Error(`could not ${what}`), { name: STUCK });

class Player {
  private readonly visits: string[] = [];
  private readonly problems: Problem[] = [];
  private ready = false;

  constructor(
    private readonly app: LiveApp,
    private readonly time: LiveTime
  ) {}

  result(): Played {
    return { visits: this.visits, problems: this.problems };
  }

  settle = (): Promise<void> => this.time.sleep(SETTLE_MS);

  private async until(
    what: string,
    done: () => Promise<boolean>
  ): Promise<void> {
    const deadline = this.time.now() + STEP_MS;
    while (!(await done())) {
      const [crash] = await this.app.crashes();
      if (crash !== undefined || this.time.now() > deadline)
        throw stuckError(what);
      await this.time.sleep(POLL_MS);
    }
  }

  private async shows(testId: string): Promise<boolean> {
    return (await this.app.shown()).includes(testId);
  }

  see(testId: string): Promise<void> {
    return this.until(`see ${testId}`, () => this.shows(testId));
  }

  leave(testId: string): Promise<void> {
    return this.until(
      `leave ${testId}`,
      async () => !(await this.shows(testId))
    );
  }

  choose(testId: string): Promise<void> {
    return this.until(`choose ${testId}`, () => this.app.choose(testId));
  }

  async choices(prefix: string): Promise<readonly string[]> {
    const ids = (await this.app.shown()).filter((id) => id.startsWith(prefix));
    if (ids.length === 0) throw stuckError(`find any ${prefix}`);
    return ids;
  }

  async backToModes(): Promise<void> {
    await this.choose('nav-back');
    await this.see('space-modes');
  }

  async playBriefly(): Promise<void> {
    await this.choose('game-session-start');
    // Some games show a board here and some ask for a setup first.
    await this.leave('play-bots-mode');
    await this.see('game-session-content');
    await this.time.sleep(PLAY_MS);
    await this.choose('nav-back');
    await this.settle();
    if (await this.shows('game-back-confirm'))
      await this.choose('game-back-confirm');
    await this.leave('game-back-confirm');
    await this.settle();
    // An ended game leaves its setup open.
    if (!(await this.shows('space-modes'))) await this.backToModes();
  }

  private async openSpace(): Promise<void> {
    await this.app.open();
    await this.see('space-start');
    await this.time.sleep(READY_MS);
    await this.choose('space-start');
    await this.see('space-modes');
  }

  private async attempt(
    steps: () => Promise<void>
  ): Promise<Trouble | undefined> {
    let stuck: string | undefined;
    try {
      if (!this.ready) await this.openSpace();
      await steps();
      await this.settle();
    } catch (error) {
      if (!(error instanceof Error) || error.name !== STUCK) throw error;
      stuck = error.message;
    }
    const [crash] = await this.app.crashes();
    this.ready = crash === undefined && stuck === undefined;
    if (crash !== undefined) return { kind: 'crash', detail: crash };
    return stuck === undefined ? undefined : { kind: 'stuck', detail: stuck };
  }

  /**
   * Stays in one page, as a person does, and opens a new one after a problem.
   * A slow moment can look stuck, so that gets a second chance. A crash never
   * does.
   */
  async visit(name: string, steps: () => Promise<void>): Promise<void> {
    this.visits.push(name);
    const first = await this.attempt(steps);
    const trouble = first?.kind === 'stuck' ? await this.attempt(steps) : first;
    if (trouble) this.problems.push({ visit: name, ...trouble });
  }
}

/** Starts every game the app lists, so a new one is included. */
export async function playGames(app: LiveApp, time: LiveTime): Promise<Played> {
  const player = new Player(app, time);
  const openList = async () => {
    await player.choose('space-mode-vs-bot');
    await player.choose('space-game-select');
    await player.see(`${GAME}chess`);
  };
  let games: readonly string[] = [];
  await player.visit('the list of games', async () => {
    await openList();
    games = await player.choices(GAME);
    await player.choose(`${GAME}chess`);
    await player.backToModes();
  });
  for (const game of games)
    await player.visit(`a game of ${game.slice(GAME.length)}`, async () => {
      await openList();
      await player.choose(game);
      await player.playBriefly();
    });
  return player.result();
}

/** Opens every place the app lists, and a space again after a reload. */
export async function visitPlaces(
  app: LiveApp,
  time: LiveTime
): Promise<Played> {
  const player = new Player(app, time);
  let modes: readonly string[] = [];
  await player.visit('a new space', async () => {
    modes = await player.choices('space-mode-');
  });
  for (const mode of modes)
    await player.visit(mode, async () => {
      await player.choose(mode);
      await player.settle();
      await player.backToModes();
    });
  await player.visit('a space after a reload', async () => {
    await app.reload();
    await player.see('space-modes');
  });
  await player.visit('the other tabs', async () => {
    await player.choose('space-back-to-spaces');
    await player.see('space-start');
    for (const tab of await player.choices('tab-')) {
      await player.choose(tab);
      await player.settle();
    }
  });
  return player.result();
}
