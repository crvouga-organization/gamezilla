import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import {
  dailyDayOf,
  dailyPuzzleIdOf,
  UTC_DAY_MS,
  utcDayOf,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  attemptOnDevice,
  packProgressOnDevice,
  playOnDevice,
  shippedEditions,
} from '@product/game-puzzle-harness/content-game-reads';
import { waitForContent } from '@product/game-puzzle-harness/content-sync';
import {
  type ContentHarness,
  contentDefinition,
} from '@product/game-puzzle-harness/content-system';
import { createContentApp } from '@product/game-puzzle-harness/example-app';
import { mountContentExample } from '@product/game-puzzle-harness/mount-content-example';
import { titleText } from '@product/game-puzzle-harness/title-text';
import { initialNumberlinkDefinition } from '@product/numberlink-client/numberlink-editor-actions';
import { numberlinkGameClient } from '@product/numberlink-client/numberlink-game-client';
import { numberlinkDaily } from '@product/numberlink-shared/numberlink-daily';
import { decodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import { numberlinkSeedPacks } from '@product/numberlink-shared/numberlink-seed-packs';
import { decodeNumberlinkState } from '@product/numberlink-shared/numberlink-state';
import { fireEvent, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  isNumberlinkAction,
  numberedCells,
  numberlinkFixture,
} from './numberlink-fixtures';

const BOB = 'bob:phone';
const PACK = 'First threads';

const SHIPPED_PACKS = numberlinkSeedPacks.slice(0, 1);
const client = numberlinkGameClient.puzzlePacks;
if (client === undefined) throw new Error('Numberlink has no puzzle client');

type View = Awaited<ReturnType<typeof mountContentExample>>;

async function click(s: ContentHarness, view: View, id: string) {
  await waitForContent(s, async () => {
    const element = view.queryByTestId(id);
    return element !== null && !element.hasAttribute('disabled');
  });
  fireEvent.click(view.getByTestId(id));
}

async function savedPaths(
  s: ContentHarness,
  attemptId: string | null
): Promise<number> {
  const saved =
    attemptId === null ? null : await attemptOnDevice(s, BOB, attemptId);
  if (saved === null) return 0;
  const progress = numberlinkPuzzlePacks.statistics?.(
    saved.definition,
    saved.state
  );
  return Number(progress?.['connectedPairs'] ?? 0);
}

async function draw(
  s: ContentHarness,
  view: View,
  path: { readonly width: number; readonly action: string }
) {
  const parsed: unknown = JSON.parse(path.action);
  if (!isNumberlinkAction(parsed))
    throw new Error('A witness step is not a Numberlink action');
  const { cells } = parsed;
  const id = (index: number) =>
    `numberlink-board-cell-${present(cells[index], 'cells[index]').y * path.width + present(cells[index], 'cells[index]').x}`;
  const cell = (index: number) => view.getByTestId(id(index));
  await click(s, view, id(0));
  for (let index = 1; index < cells.length; index += 1) {
    const step = present(cells[index], 'cells[index]');
    const from = present(cells[index - 1], 'cells[index - 1]');
    const key =
      step.x > from.x
        ? 'ArrowRight'
        : step.x < from.x
          ? 'ArrowLeft'
          : step.y > from.y
            ? 'ArrowDown'
            : 'ArrowUp';
    fireEvent.keyDown(cell(index - 1), { key });
  }
  fireEvent.click(cell(cells.length - 1));
}

async function syncedPack(s: ContentHarness) {
  await waitForContent(s, async () =>
    (await shippedEditions(s, BOB)).revisions.some(
      (entry) => entry.kind === 'pack' && titleText(entry.title) === PACK
    )
  );
  const pack = (await shippedEditions(s, BOB)).revisions.find(
    (entry) => entry.kind === 'pack' && titleText(entry.title) === PACK
  );
  if (!pack) throw new Error(`${PACK} is not shipped`);
  return pack;
}

async function openShipped(s: ContentHarness): Promise<View> {
  const pack = await syncedPack(s);
  const view = await mountContentExample(s, BOB);
  await click(s, view, 'game-choice-puzzle-library');
  await click(s, view, `content-bundled-${pack.document_id}`);
  await waitForContent(s, async () => {
    const progress = await packProgressOnDevice(s, BOB, PACK);
    return progress !== null && progress.items.length === progress.total;
  });
  return view;
}

function reachShippedDaily(s: ContentHarness): void {
  const { clock } = s.session.scheduler;
  const { puzzleIds } = present(numberlinkDaily[0], 'season');
  const shipped = new Set<string | null>(
    SHIPPED_PACKS.flatMap((pack) => pack.puzzles).map((entry) => entry.id)
  );
  const from = Math.max(utcDayOf(clock.now()), dailyDayOf(1));
  const wait = puzzleIds.findIndex((_id, days) =>
    shipped.has(dailyPuzzleIdOf(numberlinkDaily, from + days))
  );
  if (wait < 0) throw new Error('No shipped puzzle in the first season');
  clock.set(Math.max(clock.now(), (from + wait) * UTC_DAY_MS));
}

export const syncShippedPack = defineAction({
  name: 'syncShippedPack',
  act: async (s: ContentHarness) => {
    if (!s.notices.has('synced-pack')) reachShippedDaily(s);
    (await openShipped(s)).unmount();
    s.notices.set('synced-pack', PACK);
  },
});

async function checkBlockedPair(s: ContentHarness, view: View, id: string) {
  expect(view.queryByText('Check paths')).toBeNull();
  const path = {
    pairId: 'B',
    cells: [
      { x: 2, y: 2 },
      { x: 2, y: 1 },
      { x: 2, y: 0 },
    ],
  };
  await draw(s, view, { width: 5, action: JSON.stringify(path) });
  await waitForContent(
    s,
    async () =>
      !!view.queryByText('Check paths') &&
      (await attemptOnDevice(s, BOB, id))?.state ===
        JSON.stringify({ paths: [path] })
  );
  const attempt = await attemptOnDevice(s, BOB, id);
  const saved = present(attempt, 'unfinished attempt');
  enter(view.getByRole('button', { name: 'Check paths' }));
  const dialog = within(view.getByRole('dialog', { name: 'Path check' }));
  expect(
    dialog.getByText(/Pair 1 is cut off. Try shortening path 2/)
  ).toBeVisible();
  enter(dialog.getByTestId('numberlink-review-close'));
  expect(
    view.getByRole('button', { name: 'C1: path 2, unfinished' })
  ).toBeVisible();
  const afterReview = await attemptOnDevice(s, BOB, id);
  expect(afterReview).toEqual(saved);
}

export const playShippedPuzzle = defineAction({
  name: 'playShippedPuzzle',
  pool: false,
  act: async (s: ContentHarness) => {
    const title = 'First threads 9';
    const puzzle = SHIPPED_PACKS[0]?.puzzles.find(
      (entry) => entry.title === title
    );
    if (!puzzle) throw new Error(`${title} is not shipped`);
    const view = await openShipped(s);
    const item = (await packProgressOnDevice(s, BOB, PACK))?.items.find(
      (entry) => titleText(entry.title) === title
    );
    if (!item) throw new Error(`${title} is not in the pack`);

    await click(s, view, `content-pack-puzzle-${item.revisionId}`);
    await waitForContent(
      s,
      async () =>
        view
          .queryByTestId('content-attempt')
          ?.querySelector('[data-testid="numberlink-board"]') != null
    );
    const attemptId = view
      .getByTestId('content-attempt')
      .getAttribute('data-attemptid');
    const board = decodeNumberlinkDefinition(puzzle.definition);
    if (!board.valid) throw new Error(`${title} cannot be read`);
    await checkBlockedPair(s, view, present(attemptId, 'attempt'));
    for (const [index, action] of puzzle.witness.entries()) {
      await draw(s, view, { width: board.value.width, action });
      await waitForContent(
        s,
        async () => (await savedPaths(s, attemptId)) === index + 1
      );
    }
    await waitForContent(s, async () =>
      (await playOnDevice(s, BOB)).completions.some(
        (entry) => entry.puzzle_revision_id === item.revisionId
      )
    );
    await waitForContent(s, async () => !!view.queryByText('Review paths'));
    expect(view.queryByText('Check paths')).toBeNull();
    view.unmount();
  },
});

export const openNewPack = defineAction({
  name: 'openNewPack',
  act: async (s: ContentHarness) => {
    const view = await mountContentExample(s, 'alice:phone');
    try {
      await click(s, view, 'game-choice-puzzle-build');
      await click(s, view, 'content-create-pack');
      await waitForContent(
        s,
        async () => view.queryByTestId('content-pack-order') !== null
      );
      s.notices.set(
        'pack-candidates',
        String(view.queryAllByTestId(/^content-add-puzzle-/).length)
      );
    } finally {
      view.unmount();
    }
  },
});

async function openDaily(s: ContentHarness, view: View, label: string) {
  await click(s, view, 'game-choice-puzzle-daily');
  await waitForContent(
    s,
    async () =>
      view.queryByTestId('puzzle-pack-daily-play')?.textContent === label
  );
  await click(s, view, 'puzzle-pack-daily-play');
  await waitForContent(
    s,
    async () =>
      !!view
        .queryByTestId('content-attempt')
        ?.querySelector('[data-testid="numberlink-board"]')
  );
  const attempt = view.getByTestId('content-attempt');
  return {
    id: present(attempt.getAttribute('data-attemptid'), 'daily attempt'),
    source: present(attempt.getAttribute('data-sourceid'), 'puzzle source'),
  };
}

export const solveDaily = defineAction({
  name: 'solveDaily',
  weight: (s) =>
    s.notices.has('synced-pack') && !s.notices.has('daily-solved') ? 4 : 0,
  act: async (s: ContentHarness) => {
    const view = await mountContentExample(s, BOB);
    try {
      const { id, source } = await openDaily(s, view, 'Play daily puzzle');
      const puzzle = present(
        SHIPPED_PACKS.flatMap((pack) => pack.puzzles).find((entry) =>
          source.startsWith('bundled:numberlink:' + entry.id + ':')
        ),
        'daily puzzle'
      );
      const board = decodeNumberlinkDefinition(puzzle.definition);
      if (!board.valid) throw new Error('Invalid daily board');
      for (const [i, action] of puzzle.witness.toReversed().entries()) {
        expect(view.queryByText('Review paths')).toBeNull();
        expect(view.queryByText('Your solution')).toBeNull();
        await draw(s, view, { width: board.value.width, action });
        await waitForContent(
          s,
          async () => (await savedPaths(s, id)) === i + 1
        );
      }
      await waitForContent(s, async () =>
        (await playOnDevice(s, BOB)).completions.some(
          (entry) => entry.attempt_id === id
        )
      );
      s.notices.set('daily-solved', id);
      s.notices.set('daily-source', source);
    } finally {
      view.unmount();
    }
  },
});

function enter(button: HTMLElement) {
  expect(button).toBeInstanceOf(HTMLButtonElement);
  expect(button).toBeEnabled();
  expect(button.tabIndex).toBe(0);
  button.focus();
  expect(button).toHaveFocus();
  if (fireEvent.keyDown(button, { key: 'Enter' })) button.click();
  fireEvent.keyUp(button, { key: 'Enter' });
  flush();
}

function reviewPaths(view: View, labels: readonly string[]) {
  enter(view.getByRole('button', { name: 'Review paths' }));
  const dialog = within(view.getByRole('dialog', { name: 'Your solution' }));
  const button = (name: string) => dialog.getByRole('button', { name });
  const joined = () =>
    dialog.queryAllByRole('button', { name: /endpoint .*, connected$/ });
  expect(joined()).toHaveLength(0);
  expect(button('Previous path')).toBeDisabled();
  enter(button('Next path'));
  expect(joined()).toHaveLength(2);
  expect(joined()[0]?.getAttribute('aria-label')).toContain(
    'endpoint ' + labels[0] + ', connected'
  );
  enter(button('Show last path'));
  expect(joined()).toHaveLength(labels.length * 2);
  expect(button('Next path')).toBeDisabled();
  enter(button('Show only the current path'));
  expect(joined()).toHaveLength(2);
  enter(button('Previous path'));
  expect(joined()).toHaveLength(2);
  enter(button('Show paths together'));
  expect(joined()).toHaveLength((labels.length - 1) * 2);
  enter(button('Show starting board'));
  expect(joined()).toHaveLength(0);
  enter(dialog.getByTestId('numberlink-review-close'));
}

export const reopenDaily = defineAction({
  name: 'reopenDaily',
  pool: false,
  act: async (s: ContentHarness) => {
    const id = present(s.notices.get('daily-solved'), 'daily attempt');
    const attempt = await attemptOnDevice(s, BOB, id);
    const saved = present(attempt, 'saved attempt');
    const board = decodeNumberlinkDefinition(saved.definition);
    if (!board.valid) throw new Error('Invalid saved board');
    const state = decodeNumberlinkState(board.value, saved.state);
    if (!state.valid) throw new Error('Invalid saved paths');
    const view = await mountContentExample(s, BOB);
    try {
      await click(s, view, 'game-choice-puzzle-history');
      await click(s, view, 'content-attempt-' + id);
      await waitForContent(s, async () => !!view.queryByText('Review paths'));
      expect(
        view.getByTestId('content-attempt').getAttribute('data-attemptid')
      ).toBe(id);
      if (view.queryByTestId('game-result-close'))
        await click(s, view, 'game-result-close');
      reviewPaths(
        view,
        state.value.paths.map(
          (item) =>
            present(
              board.value.pairs.find((pair) => pair.id === item.pairId),
              'pair'
            ).label
        )
      );
      const afterReview = await attemptOnDevice(s, BOB, id);
      expect(afterReview).toEqual(saved);
    } finally {
      view.unmount();
    }
  },
});

export const retryDaily = defineAction({
  name: 'retryDaily',
  weight: (s) =>
    s.notices.has('daily-solved') && !s.notices.has('daily-retried') ? 2 : 0,
  act: async (s: ContentHarness) => {
    const view = await mountContentExample(s, BOB);
    try {
      const { id, source } = await openDaily(s, view, 'Play again');
      expect(s.notices.get('daily-source')).toBe(source);
      expect(s.notices.get('daily-solved')).not.toBe(id);
      expect(view.queryByText('Review paths')).toBeNull();
      expect(view.queryByText('Your solution')).toBeNull();
      expect(
        view.queryAllByRole('button', { name: /endpoint .*, connected$/ })
      ).toHaveLength(0);
      const paths = await savedPaths(s, id);
      expect(paths).toBe(0);
      s.notices.set('daily-retried', id);
    } finally {
      view.unmount();
    }
  },
});

const firstPath = { pairId: 'first', cells: numberedCells('A1 B1 C1') };
const numberlinkCatalog = contentDefinition(
  {
    id: 'numberlink',
    positionExample: {
      definition: JSON.stringify(numberlinkFixture('Two rows')),
      initial: JSON.stringify({ paths: [] }),
      action: JSON.stringify(firstPath),
      state: JSON.stringify({ paths: [firstPath] }),
      control: 'numberlink-board',
      play: (s, view) =>
        draw(s, view, { width: 3, action: JSON.stringify(firstPath) }),
    },
    title: 'Numberlink',
    client,
    content: () => numberlinkPuzzlePacks,
    packs: () => SHIPPED_PACKS,
    app: (content) =>
      createContentApp([
        {
          id: 'numberlink',
          content,
          sample: initialNumberlinkDefinition(),
        },
      ]),
  },
  [
    syncShippedPack,
    playShippedPuzzle,
    openNewPack,
    solveDaily,
    reopenDaily,
    retryDaily,
  ],
  {
    name: 'numberlink-catalog',
    id: 'games/numberlink/library',
    title: 'Numberlink Puzzle Packs, Daily Puzzles and saved paths',
    sources: [
      'product/games/numberlink/numberlink-client',
      'product/games/numberlink/numberlink-shared',
      'product/games/numberlink/numberlink-harness',
      'product/play/game-puzzle-harness',
    ],
    simulation:
      'The shipped First threads pack, mounted board and editor run against in-process storage and sync. Other packs and browser layout are left out.',
  }
);

export const NUMBERLINK_CATALOG = {
  ...numberlinkCatalog,
  prepare: async () => {
    await numberlinkGameClient.preloadMenu();
  },
};
export const NUMBERLINK_CATALOG_TARGET = systemTarget(NUMBERLINK_CATALOG);
