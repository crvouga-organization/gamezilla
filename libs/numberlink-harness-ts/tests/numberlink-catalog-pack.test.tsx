import { expect, test } from 'bun:test';
import {
  attemptOnDevice,
  packProgressOnDevice,
  playOnDevice,
  shippedEditions,
} from '@libs/game-puzzle-harness-ts/content-game-reads';
import { waitForContent } from '@libs/game-puzzle-harness-ts/content-sync';
import {
  type ContentHarness,
  createContentWorld,
} from '@libs/game-puzzle-harness-ts/content-system';
import { createContentApp } from '@libs/game-puzzle-harness-ts/example-app';
import { mountContentExample } from '@libs/game-puzzle-harness-ts/mount-content-example';
import {
  contentDeviceOffline,
  reopenContentDevice,
} from '@libs/game-puzzle-harness-ts/offline-actions';
import { titleText } from '@libs/game-puzzle-harness-ts/title-text';
import { initialNumberlinkDefinition } from '@libs/numberlink-client-ts/numberlink-editor-actions';
import { numberlinkGameClient } from '@libs/numberlink-client-ts/numberlink-game-client';
import { numberlinkDaily } from '@libs/numberlink-shared-ts/numberlink-daily';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { numberlinkSeedPacks } from '@libs/numberlink-shared-ts/numberlink-seed-packs';
import { decodeNumberlinkState } from '@libs/numberlink-shared-ts/numberlink-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { syncVirtual } from '@pkgs/sync-engine-harness-ts/scenario-boot';
import {
  dailyDayOf,
  UTC_DAY_MS,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { fireEvent, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { isNumberlinkAction } from '../src/numberlink-fixtures';

const BOB = 'bob:phone';
const PACK = 'First threads';

const SHIPPED_PACKS = numberlinkSeedPacks.slice(0, 1);
const client = numberlinkGameClient.puzzleContent;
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
  const progress = numberlinkPuzzleContent.statistics?.(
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

const reachShippedDaily = defineAction({
  name: 'reachShippedDaily',
  act: (s: ContentHarness) => {
    const shipped = new Set(
      SHIPPED_PACKS.flatMap((pack) => pack.puzzles).map((entry) => entry.id)
    );
    const at = present(numberlinkDaily[0], 'season').puzzleIds.findIndex((id) =>
      shipped.has(id)
    );
    s.session.scheduler.clock.set(dailyDayOf(at + 1) * UTC_DAY_MS);
  },
});

const syncShippedPack = defineAction({
  name: 'syncShippedPack',
  act: async (s: ContentHarness) => {
    (await openShipped(s)).unmount();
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
  const saved = present(
    await attemptOnDevice(s, BOB, id),
    'unfinished attempt'
  );
  enter(view.getByRole('button', { name: 'Check paths' }));
  const dialog = within(view.getByRole('dialog', { name: 'Path check' }));
  expect(
    dialog.getByText(/Pair 1 is cut off. Try shortening path 2/)
  ).toBeVisible();
  enter(dialog.getByTestId('numberlink-review-close'));
  expect(
    view.getByRole('button', { name: 'C1: path 2, unfinished' })
  ).toBeVisible();
  expect(await attemptOnDevice(s, BOB, id)).toEqual(saved);
}

const playShippedPuzzle = defineAction({
  name: 'playShippedPuzzle',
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

const openNewPack = defineAction({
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
  await click(s, view, 'game-choice-puzzle-library');
  await waitForContent(
    s,
    async () => view.queryByTestId('content-daily-play')?.textContent === label
  );
  await click(s, view, 'content-daily-play');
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

const solveDaily = defineAction({
  name: 'solveDaily',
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

const reopenDaily = defineAction({
  name: 'reopenDaily',
  act: async (s: ContentHarness) => {
    const id = present(s.notices.get('daily-solved'), 'daily attempt');
    const saved = present(await attemptOnDevice(s, BOB, id), 'saved attempt');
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
      expect(await attemptOnDevice(s, BOB, id)).toEqual(saved);
    } finally {
      view.unmount();
    }
  },
});

const retryDaily = defineAction({
  name: 'retryDaily',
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
      expect(await savedPaths(s, id)).toBe(0);
    } finally {
      view.unmount();
    }
  },
});

const catalogSystem = defineSystem<ContentHarness>({
  name: 'numberlink-catalog',
  actions: [
    reachShippedDaily,
    syncShippedPack,
    playShippedPuzzle,
    contentDeviceOffline,
    openNewPack,
    solveDaily,
    reopenContentDevice,
    reopenDaily,
    retryDaily,
  ],
  runtimes: [
    defineRuntime({ name: 'virtual', default: true, create: syncVirtual }),
  ],
  create: (session) =>
    createContentWorld(
      session,
      { initialContent: true },
      {
        id: 'numberlink',
        title: 'Numberlink',
        client,
        content: () => numberlinkPuzzleContent,
        packs: () => SHIPPED_PACKS,
        app: (content) =>
          createContentApp([
            {
              id: 'numberlink',
              content,
              sample: initialNumberlinkDefinition(),
            },
          ]),
      }
    ),
});

test('a fresh pack offers no addable puzzles before anyone publishes one', async () => {
  await using run = await catalogSystem.run({
    seed: 'numberlink-new-pack',
  });
  await run.apply(openNewPack);
  expect(await run.read((s) => s.notices.get('pack-candidates'))).toBe('0');
});

test('an offline guest checks a blocked path without changing progress, solves and gets the next puzzle', async () => {
  await using run = await catalogSystem.run({ seed: 'numberlink-catalog' });
  await run.apply(syncShippedPack);
  await run.apply(contentDeviceOffline, BOB);
  await run.apply(playShippedPuzzle);
  const progress = await run.read((s) => packProgressOnDevice(s, BOB, PACK));
  expect(progress?.total).toBe(32);
  expect(progress?.completedCount).toBe(1);
  expect(
    progress?.items.find(
      (entry) => titleText(entry.title) === 'First threads 9'
    )?.status
  ).toBe('completed');
  expect(titleText(progress?.next?.title)).toBe('First threads 1');
});

test('Numberlink daily paths can be reviewed by keyboard from a solved attempt after reopening offline', async () => {
  await using run = await catalogSystem.run({
    seed: 'numberlink-daily-review',
  });
  await run.apply(reachShippedDaily);
  await run.apply(syncShippedPack);
  await run.apply(contentDeviceOffline, BOB);
  await run.apply(solveDaily);
  await run.apply(reopenContentDevice, BOB);
  await run.apply(reopenDaily);
  await run.apply(retryDaily);
});
