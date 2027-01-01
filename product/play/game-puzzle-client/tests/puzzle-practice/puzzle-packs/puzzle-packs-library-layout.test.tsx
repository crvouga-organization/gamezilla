import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext, TaskHistory } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';
import { libraryView } from '../../puzzle-fixture-views';
import {
  OWN,
  PLACES,
  PUBLISHED_PUZZLE,
  renderLibrary,
  renderPlace,
  renderWide,
  VIEW,
} from './puzzle-packs-library-fixtures';

const observers: {
  callback: (entries: { isIntersecting: boolean }[]) => void;
}[] = [];

class RecordingObserver {
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    observers.push({ callback });
  }
  observe(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: RecordingObserver,
  });
});

afterEach(cleanup);

// regression: content-library-one-long-page
// regression: content-library-scrolled-past-title
// regression: library-sections-hang-left
test('playing, building and looking back never share a screen', () => {
  for (const place of PLACES) {
    renderPlace(place);
    for (const testid of OWN[place])
      expect(screen.queryByTestId(testid)).not.toBeNull();
    for (const other of PLACES.filter((entry) => entry !== place))
      for (const testid of OWN[other])
        expect(screen.queryByTestId(testid)).toBeNull();
    expect(document.querySelector('[role="tab"]')).toBeNull();
    expect(
      document
        .querySelector('[data-component="EmbeddedScreen"]')
        ?.getAttribute('data-screen')
    ).toBe(`puzzle-packs-home-${place}`);
    cleanup();
  }
});

test('Play waits for the first pack list and keeps it visible during later updates', () => {
  const [syncing, setSyncing] = createSignal(true);
  const [completed, setCompleted] = createSignal(2);
  renderLibrary(
    mergeProps(VIEW, {
      get bundledPacks() {
        const progress = { completed: completed(), total: 5 };
        return VIEW.bundledPacks.map((pack) => ({ ...pack, progress }));
      },
      get syncing() {
        return syncing();
      },
    })
  );
  const packs = () => screen.queryByTestId('content-starter-packs');
  expect(packs()).toBeNull();
  expect(screen.getByTestId('content-more-packs').textContent).toContain(
    'Loading more puzzles and packs'
  );
  setSyncing(false);
  flush();
  expect(packs()?.textContent).toContain('Starter pack');
  const card = screen.getByTestId('content-bundled-bundled-1');
  setSyncing(true);
  setCompleted(3);
  flush();
  expect(packs()?.textContent).toContain('Starter pack');
  expect(screen.getByTestId('content-bundled-bundled-1')).toBe(card);
  expect(card.textContent).toContain('3 of 5 solved');
});

// regression: stored-packs-wait-for-the-server
test('Play shows packs already on the device while the server is still answering', () => {
  renderPlace('packs', { syncing: true, packsStored: true });
  expect(screen.queryByTestId('content-starter-packs')).not.toBeNull();
  expect(screen.queryByTestId('content-more-packs')).toBeNull();
});

test('Play lists the named packs first, each with how far along it is', () => {
  const editions: string[] = [];
  const played: string[] = [];
  renderPlace('packs', {
    more: { owned: false, attempts: false, published: true },
    published: [
      PUBLISHED_PUZZLE,
      { ...PUBLISHED_PUZZLE, id: 'revision-2', kind: 'pack', difficulty: '' },
    ],
    onOpenEdition: (id) => editions.push(id),
    onPlay: (id) => played.push(id),
  });
  const rows = [
    ...document.querySelectorAll(
      '[data-testid^="content-bundled-"], [data-testid^="content-published-"]'
    ),
  ].map((row) => row.getAttribute('data-testid'));
  expect(rows).toEqual([
    'content-bundled-bundled-1',
    'content-published-revision-1',
    'content-published-revision-2',
  ]);
  expect(
    screen
      .getByTestId('content-bundled-bundled-1')
      .querySelector('[data-testid="content-pack-solved"]')?.textContent
  ).toBe('2 of 5 solved');
  fireEvent.click(screen.getByTestId('content-bundled-bundled-1'));
  fireEvent.click(screen.getByTestId('content-published-revision-2'));
  fireEvent.click(screen.getByTestId('content-published-revision-1'));
  expect(editions).toEqual(['bundled-r1', 'revision-2']);
  expect(played).toEqual(['revision-1']);
  expect(screen.queryByTestId('content-create-puzzle')).toBeNull();
});

test('a puzzle that could not be started is said first, with its retry', () => {
  const retried: string[] = [];
  renderPlace('packs', {
    playFailure: 'No room left.',
    onRetryPlay: () => retried.push('again'),
  });
  const notice = screen.getByTestId('content-play-failed');
  expect(notice.textContent).toContain('The puzzle was not started');
  expect(notice.textContent).toContain('No room left.');
  fireEvent.click(present(notice.querySelector('button'), 'the retry button'));
  expect(retried).toEqual(['again']);
});

// regression: library-continue-holds-finished
test('History keeps unfinished and solved apart; playtests are their own list', () => {
  const section = (row: HTMLElement) =>
    row.closest('[data-component="PreviewCardGrid"]');
  renderPlace('history');
  const unfinished = screen.getByTestId('content-attempt-attempt-1');
  expect(section(unfinished)?.textContent).toContain('Continue playing');
  expect(section(unfinished)?.textContent).toContain(
    'Each puzzle keeps your place, even if its author changes it later.'
  );
  const finished = screen.getByTestId('content-attempt-attempt-2');
  expect(section(finished)?.textContent?.startsWith('Solved')).toBe(true);
  expect(section(unfinished)).not.toBe(section(finished));
  expect(screen.queryByTestId('content-attempt-playtest-1')).toBeNull();
  expect(screen.getByTestId('content-history-solved').textContent).toContain(
    '1'
  );
  expect(
    screen.getByTestId('content-history-unfinished').textContent
  ).toContain('1');
  cleanup();
  renderPlace('playtests');
  const playtest = screen.getByTestId('content-attempt-playtest-1');
  expect(section(playtest)?.textContent).toContain('1 practice run');
  expect(section(playtest)?.textContent).toContain(
    "Practice runs don't count toward your progress."
  );
});

// regression: content-library-scrolled-past-title
// regression: library-engineer-copy
test('the history note is plain and said once for the list', () => {
  renderPlace('history', {
    attempts: [
      { id: 'attempt-1', title: 'Count to seven', completed: false },
      { id: 'attempt-3', title: 'Count to eight', completed: false },
      { id: 'attempt-4', title: 'Count to ten', completed: false },
    ],
  });
  expect(
    screen.getAllByText(
      'Each puzzle keeps your place, even if its author changes it later.'
    )
  ).toHaveLength(1);
  const text = document.body.textContent ?? '';
  expect(text).not.toContain('Your progress is kept at this edition.');
  expect(text).not.toContain('Each attempt keeps your progress');
  expect(text).not.toMatch(/\bedition\b/i);
  cleanup();
  renderPlace('playtests', {
    playtests: [
      { id: 'playtest-1', title: 'Count to eleven', completed: false },
      { id: 'playtest-2', title: 'Count to twelve', completed: false },
    ],
  });
  expect(
    screen.getAllByText("Practice runs don't count toward your progress.")
  ).toHaveLength(1);
  expect(document.body.textContent).not.toContain('Playtests change no');
});

// regression: library-continue-sparse-desktop
test('two unfinished puzzles are their list alone, never padded with picks', () => {
  renderWide('history', {
    attempts: [
      { id: 'attempt-1', title: 'Count to seven', completed: false },
      { id: 'attempt-3', title: 'Count to eight', completed: false },
    ],
  });
  expect(screen.queryByTestId('content-library-more-to-play')).toBeNull();
  expect(screen.queryByText('More to play')).toBeNull();
  expect(screen.queryByTestId('content-published-revision-1')).toBeNull();
  expect(screen.queryByTestId('content-bundled-bundled-1')).toBeNull();
});

test('every list says when it is empty', () => {
  const empty = {
    bundledPacks: [],
    drafts: [],
    attempts: [],
    playtests: [],
    published: [],
  };
  const states: Record<(typeof PLACES)[number], string> = {
    packs: 'No published puzzles yet',
    creations: 'Nothing built yet',
    playtests: 'No playtests yet',
    history: 'Nothing played yet',
  };
  for (const place of PLACES) {
    renderPlace(place, empty);
    expect(document.body.textContent).toContain(states[place]);
    expect(
      document.querySelector('[data-component="PreviewCardGrid"]')
    ).toBeNull();
    cleanup();
  }
});

test('each list ends in a spinner that loads its own next page', () => {
  const asked: string[] = [];
  const paged = {
    more: { owned: true, attempts: true, published: true },
    onMoreOwned: () => asked.push('owned'),
    onMoreAttempts: () => asked.push('attempts'),
    onMorePublished: () => asked.push('published'),
  };
  const labels: Record<(typeof PLACES)[number], string> = {
    packs: 'Loading more puzzles and packs',
    creations: 'Loading more of your drafts and publications',
    playtests: 'Loading earlier attempts',
    history: 'Loading earlier attempts',
  };
  for (const place of PLACES) {
    renderPlace(place, paged);
    const spinners = screen.getAllByRole('status');
    expect(
      spinners.map((spinner) => spinner.getAttribute('aria-label'))
    ).toEqual([labels[place]]);
    expect(
      screen
        .queryAllByRole('button')
        .filter((button) => /^Load /.test(button.textContent ?? ''))
    ).toEqual([]);
    for (const observer of observers)
      observer.callback([{ isIntersecting: true }]);
    observers.length = 0;
    cleanup();
  }
  expect(asked).toEqual(['published', 'owned', 'attempts', 'attempts']);
});

test('a list at its last page has no spinner under it', () => {
  for (const place of PLACES) {
    renderPlace(place, { syncing: false });
    expect(screen.queryAllByRole('status')).toEqual([]);
    cleanup();
  }
});

// regression: health-published-list-end-collapses
test('published packs keep the list-end slot after the last page arrives', () => {
  const [more, setMore] = createSignal(true);
  renderLibrary(
    mergeProps(VIEW, {
      published: [
        {
          ...PUBLISHED_PUZZLE,
          id: 'revision-pack',
          kind: 'pack' as const,
          difficulty: '',
        },
      ],
      get more() {
        return { owned: false, attempts: false, published: more() };
      },
    })
  );
  const browse = screen.getByTestId('content-library-browse');
  expect(screen.getByTestId('content-more-published')).toBeTruthy();
  setMore(false);
  flush();
  expect(screen.queryByTestId('content-more-published')).toBeNull();
  expect(screen.queryAllByRole('status')).toEqual([]);
  expect(
    browse.querySelector('[data-testid="content-published-end"]')
  ).not.toBeNull();
});

test('the browse section stays mounted when the first sync settles empty', () => {
  const [syncing, setSyncing] = createSignal(false);
  renderLibrary(
    mergeProps(VIEW, {
      published: [],
      bundledPacks: [],
      more: { owned: false, attempts: false, published: false },
      get syncing() {
        return syncing();
      },
    })
  );
  const browse = screen.getByTestId('content-library-browse');
  expect(screen.getByText('No published puzzles yet')).toBeTruthy();
  setSyncing(true);
  flush();
  expect(screen.getByTestId('content-library-browse')).toBe(browse);
  expect(screen.queryByText('No published puzzles yet')).toBeNull();
  setSyncing(false);
  flush();
  expect(screen.getByTestId('content-library-browse')).toBe(browse);
  expect(screen.getByText('No published puzzles yet')).toBeTruthy();
  expect(
    browse.querySelector('[data-testid="content-published-end"]')
  ).not.toBeNull();
});

// regression: health-empty-published-list-end-collapses
test('an empty published list keeps the list-end slot after syncing finishes', () => {
  const [syncing, setSyncing] = createSignal(false);
  renderLibrary(
    mergeProps(VIEW, {
      published: [],
      more: { owned: false, attempts: false, published: false },
      get syncing() {
        return syncing();
      },
    })
  );
  const browse = screen.getByTestId('content-library-browse');
  const before = browse.getBoundingClientRect().height;
  expect(
    browse.querySelector('[data-testid="content-published-end"]')
  ).not.toBeNull();
  setSyncing(true);
  flush();
  expect(screen.getByTestId('content-more-published')).toBeTruthy();
  expect(browse.getBoundingClientRect().height).toBe(before);
  setSyncing(false);
  flush();
  expect(
    browse.querySelector('[data-testid="content-published-end"]')
  ).not.toBeNull();
  expect(browse.getBoundingClientRect().height).toBe(before);
});

// regression: pack-list-empty-art-while-loading-more
test('the empty art never shows under a list that has rows or is still loading', () => {
  const art = 'No published puzzles yet';
  renderPlace('packs', { published: [], syncing: true });
  expect(screen.queryByText(art)).toBeNull();
  expect(screen.getByRole('status')).toBeTruthy();
  cleanup();
  renderPlace('packs', {
    published: [],
    more: { owned: false, attempts: false, published: true },
  });
  expect(screen.queryByText(art)).toBeNull();
  cleanup();
  renderPlace('packs', { published: [], syncing: false });
  expect(screen.queryByTestId('content-bundled-bundled-1')).not.toBeNull();
  expect(screen.queryByText(art)).toBeNull();
  expect(document.querySelector('[data-component="EmptyState"]')).toBeNull();
  cleanup();
  renderPlace('packs', { published: [], bundledPacks: [] });
  expect(screen.queryByText(art)).not.toBeNull();
});

test('every list still loading shows a spinner, not its empty state', () => {
  const empty = {
    bundledPacks: [],
    drafts: [],
    attempts: [],
    playtests: [],
    published: [],
    syncing: true,
  };
  const states = [
    'No published puzzles yet',
    'Nothing built yet',
    'No playtests yet',
    'Nothing played yet',
  ];
  for (const place of PLACES) {
    renderPlace(place, empty);
    for (const text of states)
      expect(document.body.textContent).not.toContain(text);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    cleanup();
  }
});

test('returning from a pack restores the library scroll for its game and space', () => {
  const [game, setGame] = createSignal('game-one');
  const [space, setSpace] = createSignal('/space/one');
  const [open, setOpen] = createSignal(false);
  renderWithI18n(() => (
    <TaskHistory current={space}>
      <TaskContext scope="content" viewport={{ width: 414, height: 714 }}>
        <Show when={!open()} fallback={<Observation>Pack details</Observation>}>
          {libraryView(
            mergeProps(VIEW, {
              get gameId() {
                return game();
              },
              onOpenEdition: () => setOpen(true),
            })
          )}
        </Show>
      </TaskContext>
    </TaskHistory>
  ));
  const library = screen.getByTestId('content-library');
  library.scrollTop = 120;
  fireEvent.scroll(library);
  fireEvent.click(screen.getByTestId('content-bundled-bundled-1'));
  expect(screen.queryByTestId('content-library')).toBeNull();
  setSpace('/space/one?puzzle-trail=pack');
  flush();

  setSpace('/space/one?puzzle-place=packs');
  setOpen(false);
  flush();
  expect(screen.getByTestId('content-library').scrollTop).toBe(120);

  setGame('game-two');
  flush();
  expect(screen.getByTestId('content-library').scrollTop).toBe(0);

  setGame('game-one');
  flush();
  expect(screen.getByTestId('content-library').scrollTop).toBe(120);

  setSpace('/space/two');
  flush();
  expect(screen.getByTestId('content-library').scrollTop).toBe(0);
});

test('a long catalogue only draws nearby editions and retains focus across a refresh', () => {
  let reads = 0;
  const editions = Array.from({ length: 300 }, (_, index) => ({
    ...PUBLISHED_PUZZLE,
    get id() {
      reads++;
      return 'edition-' + String(index);
    },
    title: 'Puzzle ' + String(index),
  }));
  const [published, refresh] = createSignal(editions);
  const played: string[] = [];
  const view = mergeProps(VIEW, {
    get published() {
      return published();
    },
    onPlay: (id: string) => played.push(id),
  });
  const phone = { width: 390, height: 720 };
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={phone} collection={phone}>
      {libraryView(view)}
    </TaskContext>
  ));
  const card = screen.getByTestId('content-published-edition-0');
  card.focus();
  expect(
    document.querySelectorAll('[data-testid^="content-published-"]').length
  ).toBeLessThan(30);
  expect(reads).toBeLessThan(editions.length);
  refresh(editions.map((entry) => ({ ...entry, title: 'Updated' })));
  flush();
  expect(document.activeElement).toBe(card);
  expect(card.textContent).toContain('Updated');
  fireEvent.click(card);
  expect(played).toEqual(['edition-0']);
});
