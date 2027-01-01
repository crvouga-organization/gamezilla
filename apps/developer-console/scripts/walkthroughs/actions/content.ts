import { expect } from '@playwright/test';
import {
  type JourneyHost,
  spaceLinkFromLocation,
} from '@product/app-shell-harness/journey-types';
import {
  observeEarlierNumberlink,
  reviseNumberlinkJourney,
} from '@product/app-shell-harness/numberlink-revision-journey';
import { openPuzzlePacksLibrary } from '@product/app-shell-harness/puzzle-packs-library-navigation';
import {
  keepSokobanWorkOffline,
  observePublicationWaiting,
  observeReconnectedSokoban,
  publishSokobanWhileOffline,
  reconnectSokobanPeople,
} from '@product/app-shell-harness/sokoban-offline-journey';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { open } from './people';
import { hosting } from './variants';

type Game = 'sokoban' | 'numberlink';

export async function openPackSection(
  p: Player,
  game: Game,
  section: 'play' | 'build' | 'history'
) {
  if (section !== 'play') {
    await p.hit(H.navBack);
    await p
      .loc(H.gameMenu(game))
      .or(p.loc(H.gameChoice('puzzle-build')))
      .filter({ visible: true })
      .first()
      .waitFor();
  }
  await openPuzzlePacksLibrary(p.ui, game, section);
}

const starters = {
  numberlink: { id: 'numberlink-first-threads', title: 'First threads' },
  sokoban: { id: 'sokoban-starter', title: 'Warehouse basics' },
};

export async function expectStarterPacks(p: Pick<Player, 'see'>, game: Game) {
  const { id, title } = starters[game];
  await p.see('content-starter-packs');
  await p.see(`content-bundled-bundled:${game}:${id}`, title);
}

async function begin(p: Player) {
  const attempt = p.loc('content-attempt');
  await attempt.or(p.loc('content-start-attempt')).first().waitFor();
  if (!(await attempt.isVisible()))
    await p.hit('content-start-attempt', 'content-continue-attempt');
  await p.see('content-attempt');
}
export async function starter(d: Director, game: Game) {
  await hosting(d);
  const a = d.actor('A');
  const id = game === 'sokoban' ? 'sokoban-starter' : 'numberlink-crossroads';
  await d.step(
    ['pack', 'Packs', 'A'],
    'Choose the starter pack',
    'A new player can start the first challenge',
    async () => {
      await openPuzzlePacksLibrary(a.ui, game, 'play');
      await a.hit('content-bundled-bundled:' + game + ':' + id);
      await a.see('content-pack-next');
      await a.see('content-pack-progress', '0 of');
    }
  );
  await d.step(
    ['start', 'Packs', 'A'],
    'Begin the first puzzle',
    'The player has a new attempt',
    async () => {
      await a.hit('content-pack-next');
      await begin(a);
      await a.see(game + '-board');
    }
  );
  return a;
}
export async function counts(p: Player, value: string) {
  await p.verify(
    value + ' moves, ' + (value === '2' ? 1 : 0) + ' pushes',
    async () => {
      const counts = p.loc('sokoban-counts');
      await expect(counts).toHaveAttribute('data-moves', value);
      await expect(counts).toHaveAttribute(
        'data-pushes',
        value === '2' ? '1' : '0'
      );
      return await counts.innerText();
    }
  );
}
async function progress(p: Player) {
  if (!(await p.loc('content-attempt-complete').isVisible()))
    await p.hit('content-open-progress');
  await p.see('content-attempt-complete', 'Completion saved');
  await p.see('content-next-puzzle');
}
async function warehouse(d: Director) {
  const a = await starter(d, 'sokoban');
  await d.step(
    ['push', 'Warehouse', 'A'],
    'Walk up to the crate',
    'The worker moves without pushing the crate',
    async () => {
      await a.loc('sokoban-board').press('ArrowRight');
      await counts(a, '1');
      await a.see('content-position-save-status', 'Progress saved');
    }
  );
  for (const [key, value] of [
    ['undo', '0'],
    ['redo', '1'],
  ] as const)
    await d.step(
      [key, 'Warehouse', 'A'],
      key === 'undo' ? 'Undo the step' : 'Restore the step',
      'The move counter returns to ' + value,
      async () => {
        await a.hit('content-' + key);
        await counts(a, value);
      }
    );
  await d.step(
    ['solve', 'Warehouse', 'A'],
    'Push the crate onto its goal',
    'The first puzzle is solved and the next is available',
    async () => {
      await a.loc('sokoban-board').press('ArrowRight');
      await counts(a, '2');
      await progress(a);
    }
  );
  await d.step(
    ['next', 'Packs', 'A'],
    'Start the second puzzle',
    'A separate attempt begins with clear counters',
    async () => {
      await a.hit('content-next-puzzle');
      await a.absent('content-attempt-complete');
      await begin(a);
      await counts(a, '0');
    }
  );
}
async function line(p: Player, cells: number[]) {
  const board = p.loc('content-attempt').getByTestId('numberlink-board');
  const at = (i: number) => board.getByTestId('numberlink-board-cell-' + i);
  const start = cells[0],
    last = cells.at(-1);
  if (start === undefined || last === undefined)
    throw Error('Path has no endpoints');
  const first = at(start),
    end = at(last);
  const connected = async () =>
    (await first.getAttribute('data-connected')) === 'true' &&
    (await end.getAttribute('data-connected')) === 'true';
  await p.verify('Path joins both endpoints', async () => {
    await expect
      .poll(
        async () => {
          if (await connected()) return true;
          await expect(first).toBeEnabled();
          await draw(p, cells);
          return connected();
        },
        { intervals: [450, 850, 1400], timeout: 10000 }
      )
      .toBe(true);
    return (await first.getAttribute('aria-label')) ?? '';
  });
  await p.see('content-position-save-status', 'Progress saved');
}
async function draw(p: Player, cells: number[]) {
  const board = p.loc('content-attempt').getByTestId('numberlink-board');
  const at = (i: number) => board.getByTestId('numberlink-board-cell-' + i);
  const start = cells[0];
  if (start === undefined) throw Error('Missing start');

  await at(start).hover();
  await p.page.mouse.down();
  try {
    for (const n of cells.slice(1)) {
      const box = await at(n).boundingBox();
      if (!box) throw Error('Numberlink tile is unavailable: ' + n);
      await p.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
        steps: 6,
      });
    }
  } finally {
    await p.page.mouse.up();
  }
}
async function courtyard(d: Director) {
  const a = await starter(d, 'numberlink');
  await d.step(
    ['trace', 'Crossroads', 'A'],
    'Follow the north and east edges',
    'One complete path can be undone',
    async () => {
      await line(a, [0, 1, 2, 3, 7, 11]);
      await a.verify('Undo available', async () => {
        await expect(a.loc('content-undo')).toBeEnabled();
        return 'Path saved';
      });
    }
  );
  await d.step(
    ['erase', 'Crossroads', 'A'],
    'Undo the first line',
    'The path can be restored',
    async () => {
      await a.hit('content-undo');
      await a.verify('Redo available', async () => {
        await expect(a.loc('content-redo')).toBeEnabled();
        return 'Can redo';
      });
    }
  );
  await d.step(
    ['solve', 'Crossroads', 'A'],
    'Restore the line and connect the remaining pair',
    'The board is solved around the central opening',
    async () => {
      await a.hit('content-redo');
      await expect(
        a.loc('content-attempt').getByTestId('numberlink-board-cell-1')
      ).toHaveAttribute('aria-label', /connected/);
      await line(a, [4, 8, 12, 13, 14, 15]);
      await progress(a);
    }
  );
}
const stages: Record<string, [string, string]> = {
  hostSpace: ['Host an independent space', H.spaceStop],
  hostNumberlinkGuestSpace: ['Make a second space for the solver', H.spaceStop],
  hostSokobanOfflineGuestSpace: [
    'Start a space on Basil’s device',
    H.spaceStop,
  ],
  openNumberlink: [
    'Open the Numberlink editor library',
    'content-library-mine',
  ],
  authorNumberlinkRiver: ['Design, test and publish River', 'content-author'],
  authorNumberlinkValley: ['Design, test and publish Valley', 'content-author'],
  authorNumberlinkPack: [
    'Order both puzzles and publish a pack',
    'content-edition',
  ],
  discoverNumberlinkPack: [
    'Find the published pack from another device',
    'content-pack-puzzles',
  ],
  startEarlierNumberlinkEdition: [
    'Draw a path on the first edition',
    'content-attempt',
  ],
  publishChangedNumberlinkEdition: [
    'Publish an edited endpoint under a new title',
    'content-edition',
  ],
  returnThroughEarlierNumberlinkPack: [
    'Return to the existing pack',
    'content-attempt',
  ],
  observeOriginalNumberlinkEdition: [
    'Verify the saved line and original edition',
    'numberlink-board',
  ],
  openSokobanBeforeDisconnecting: [
    'Choose the builder',
    'content-library-mine',
  ],
  openSokobanStarterBeforeDisconnecting: [
    'Open and cache the starter pack',
    'content-play-packs',
  ],
  buildAndPlaytestSokobanWithoutConnection: [
    'Build and playtest a warehouse offline',
    'content-author',
  ],
  playSokobanStarterWithoutConnection: [
    'Complete the cached puzzle offline',
    'sokoban-board',
  ],
  publishSokobanWithoutConnection: [
    'Try publishing while disconnected',
    'content-publication-pending',
  ],
  observeSokobanPublicationWaiting: [
    'Check the queued publication',
    'content-publication-pending',
  ],
  observeSokobanConnectionRestored: ['Reconnect both devices', H.spaceStop],
  observeSokobanPublishedAfterReconnecting: [
    'Inspect the new publication',
    'content-author',
  ],
  discoverSokobanAfterReconnecting: [
    'Find the newly published puzzle',
    'sokoban-board',
  ],
};
function chapter(d: Director, p: Player): JourneyHost['act'] {
  return async (name, gestures) => {
    const label = stages[name];
    if (!label) throw Error('No experience checkpoint for ' + name);
    const [action, control] = label;
    const id = name.replace(/[A-Z]/g, (v) => '-' + v.toLowerCase());
    await d.step(
      [id, p.id === 'A' ? 'Author' : 'Player', p.id],
      action,
      'The ' + controlTitle(control) + ' is visible',
      async () => {
        await gestures(p.ui);
        await p.see(control);
      }
    );
  };
}
function controlTitle(control: string) {
  return control.replace(/^(content|space)-/, '').replaceAll('-', ' ');
}
function devices(d: Director): JourneyHost {
  const a = d.actor('A'),
    b = d.actor('B');
  const unavailable = async (): Promise<never> => {
    throw Error('Unsupported device operation in a local publishing journey');
  };
  const anonymous = async (access: string) => {
    if (access !== 'anonymous') throw Error('Expected a guest');
  };
  const deferred = new Map<string, Parameters<JourneyHost['defer']>[1]>();
  const device = (p: Player) => ({
    offline: () => p.page.context().setOffline(true),
    online: () => p.page.context().setOffline(false),
    reopen: async () => {
      await p.page.reload();
    },
    spaceLink: async () => spaceLinkFromLocation(await p.takeAddress()),
  });
  return {
    ...device(a),
    runId: d.result.run.slice(-6),
    browser: null,
    showsPuzzleAnswers: false,
    now: async () => d.time() * 1000,
    elapse: unavailable,
    open: async (access) => {
      await anonymous(access);
      await open(d);
    },
    openPeer: anonymous,
    peerDevice: { ...device(b), anotherSignedInDevice: unavailable },
    copiedSpaceLink: unavailable,
    guestMember: unavailable,
    openAndChooseSettings: unavailable,
    reopenEachScreen: unavailable,
    openLink: (path) => a.goto(path),
    openGuest: (path) => b.goto(path),
    act: chapter(d, a),
    actAsGuest: chapter(d, b),
    defer: (key, clean) => {
      deferred.set(key, clean);
    },
    settle: (key) => {
      deferred.delete(key);
    },
  };
}
export const content: Plan[] = [
  {
    spec: journey({
      id: 'warehouse',
      title: 'Two steps to the goal',
      description:
        'Walk, undo, redo and solve the first warehouse before moving to the next puzzle.',
      features: ['games', 'puzzles', 'sokoban'],
      roles: ['Solver'],
      routes: spaceRoutes,
      states: ['starter pack', 'push', 'undo', 'redo', 'solved', 'next puzzle'],
      sources: [
        'sokoban/starter-pack',
        'sokoban/move-and-push',
        'sokoban/undo-and-redo-moves',
        'sokoban/complete-puzzles',
        'puzzles/pack-progression',
      ],
    }),
    perform: warehouse,
  },
  {
    spec: journey({
      id: 'courtyard',
      title: 'Paths around a courtyard',
      description:
        'Join the pairs on the Crossroads board by dragging and correct a path before solving.',
      features: ['games', 'numberlink', 'puzzles'],
      roles: ['Solver'],
      routes: spaceRoutes,
      states: ['pack', 'path', 'undo', 'redo', 'solved'],
      sources: [
        'numberlink/draw-paths',
        'numberlink/complete-and-edit',
        'puzzles/pack-progression',
      ],
    }),
    perform: courtyard,
  },
  {
    spec: journey({
      id: 'editions',
      title: 'Publish a pack and revise a puzzle',
      description:
        'Alice publishes two Numberlink boards. Basil keeps his original path when Alice revises the first puzzle.',
      features: ['games', 'puzzles', 'numberlink'],
      roles: ['Author', 'Solver'],
      routes: spaceRoutes,
      states: [
        'draft',
        'preview',
        'playtest',
        'published',
        'discovered',
        'revised',
        'original edition',
      ],
      sources: [
        'puzzles/author-drafts',
        'puzzles/author-packs',
        'puzzles/playtest-drafts',
        'puzzles/publish-packs',
        'puzzles/publish-puzzles',
        'puzzles/edition-rules',
        'puzzles/keep-attempts',
      ],
    }),
    async perform(d) {
      const host = devices(d);
      const kept = await reviseNumberlinkJourney(host, async ({ ui }, row) => {
        const p = d.players.find((player) => player.ui === ui);
        if (!p) throw Error('Unknown Numberlink device');
        await line(p, [row * 3, row * 3 + 1, row * 3 + 2]);
      });
      await observeEarlierNumberlink(host, kept);
    },
  },
  {
    spec: journey({
      id: 'offline-publish',
      title: 'Publish after reconnecting',
      description:
        'Build a Sokoban puzzle offline while a second player solves a cached board. Reconnect and open the new publication.',
      features: ['games', 'puzzles', 'sokoban', 'presence'],
      roles: ['Author', 'Solver'],
      routes: spaceRoutes,
      states: [
        'offline',
        'building',
        'playtest',
        'queued publication',
        'reconnected',
        'discovered',
      ],
      sources: [
        'puzzles/offline-work',
        'puzzles/publication-recovery',
        'sokoban/build-boards',
        'sokoban/place-pieces',
        'sokoban/publish-sokoban-puzzles',
        'sokoban/warehouse-packs',
      ],
    }),
    async perform(d) {
      const host = devices(d);
      const kept = await keepSokobanWorkOffline(host);
      await publishSokobanWhileOffline(host);
      await observePublicationWaiting(host);
      await reconnectSokobanPeople(host);
      await observeReconnectedSokoban(host, kept);
    },
  },
];
