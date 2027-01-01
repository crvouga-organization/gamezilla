import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ContentPlayPacksView } from '@product/game-puzzle-client/puzzle-packs-library-hub-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderPlace, renderWide, VIEW } from './puzzle-packs-library-fixtures';

afterEach(cleanup);

for (const render of [renderPlace, renderWide]) {
  test(
    'open the shared board above a long list of solo packs with ' + render.name,
    () => {
      const opened: string[] = [];
      const solo = Array.from({ length: 48 }, (_, index) => ({
        id: 'pack-' + index,
        document_id: 'board-' + index,
        kind: 'pack' as const,
        title: 'Warehouse ' + index,
        description: '',
        difficulty: 'Easy',
        progress: { completed: 0, total: 8 },
      }));
      render('packs', {
        bundledPacks: [
          ...solo,
          {
            id: 'room-puzzles',
            document_id: 'room-puzzles',
            shared: true,
            kind: 'pack',
            title: 'Twin lanes',
            description: 'Move both crates',
            difficulty: '',
            progress: { completed: 1, total: 2 },
          },
        ],
        onOpenEdition: (id) => opened.push(id),
      });
      const room = () => screen.getByTestId('content-bundled-room-puzzles');
      expect(room().textContent).toContain('Solve with friends');
      expect(room().textContent).toContain('Twin lanes');
      expect(
        screen.getByTestId('content-pack-continue-card').textContent
      ).toContain('Warehouse 0');
      expect(screen.getByTestId('content-starter-packs').contains(room())).toBe(
        false
      );
      const field = screen.getByRole('searchbox');
      for (const value of ['Twin lanes', 'solve WITH friends']) {
        fireEvent.input(field, { target: { value } });
        flush();
        expect(screen.queryByTestId('content-starter-packs')).toBeNull();
        expect(screen.queryByText('No matching packs or puzzles')).toBeNull();
        expect(room()).toBeTruthy();
      }
      fireEvent.click(room());
      expect(opened).toEqual(['room-puzzles']);
      fireEvent.input(field, { target: { value: 'Warehouse' } });
      flush();
      expect(screen.queryByTestId('content-bundled-room-puzzles')).toBeNull();
    }
  );

  test(
    'find a pack or a playable puzzle by its details with ' + render.name,
    () => {
      const opened: string[] = [];
      const played: string[] = [];
      render('packs', {
        bundledPacks: VIEW.bundledPacks.map((pack) => ({
          ...pack,
          title: 'Grid 7×7',
          description: 'Join the pairs.',
          difficulty: 'Medium',
          resume: { revisionId: 'saved', title: 'Seven', preview: 'board' },
        })),
        onOpenEdition: (id) => opened.push(id),
        onPlay: (id) => played.push(id),
      });
      const field = screen.getByRole('searchbox', {
        name: 'Search packs and puzzles',
      });
      const search = (value: string) => {
        fireEvent.input(field, { target: { value } });
        flush();
      };
      const resume = screen.getByTestId('content-pack-continue');
      search('   ');
      expect(screen.getByTestId('content-pack-continue')).toBe(resume);
      search('  PAIRS   medium 7x7 ');
      expect(screen.queryByTestId('content-pack-continue-card')).toBeNull();
      expect(screen.getByRole('searchbox')).toBe(field);
      expect(screen.queryByTestId('content-published-revision-1')).toBeNull();
      const pack = screen.getByTestId('content-bundled-bundled-1');
      expect(pack.textContent).toContain('2 of 5 solved · Medium');
      fireEvent.click(pack);
      expect(opened).toEqual(['bundled-r1']);
      search('easy seven');
      expect(screen.queryByTestId('content-starter-packs')).toBeNull();
      fireEvent.click(screen.getByTestId('content-published-revision-1'));
      expect(played).toEqual(['revision-1']);
      search('nothing here');
      expect(screen.queryByTestId('content-pack-continue-card')).toBeNull();
      expect(screen.getByText('No matching packs or puzzles')).toBeTruthy();
      expect(screen.queryByText('No published puzzles yet')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
      flush();
      expect(field).toHaveValue('');
      expect(screen.getByTestId('content-bundled-bundled-1')).toBeTruthy();
      expect(screen.getByTestId('content-published-revision-1')).toBeTruthy();
      expect(screen.getByTestId('content-pack-continue')).toBe(resume);
    }
  );
}

test('a search includes later pages and newly available pack grades', () => {
  const [page, setPage] = createSignal(1);
  const view = () => ({
    ...VIEW,
    more: { ...VIEW.more, published: page() === 1 },
    syncing: page() === 2,
    published: page() >= 3 ? VIEW.published : [],
    bundledPacks:
      page() < 4
        ? VIEW.bundledPacks
        : VIEW.bundledPacks.map((pack) => ({ ...pack, difficulty: 'Easy' })),
  });
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentPlayPacksView view={view()} />
    </TaskContext>
  ));
  const field = screen.getByRole('searchbox', {
    name: 'Search packs and puzzles',
  });
  fireEvent.input(field, { target: { value: 'easy' } });
  flush();
  expect(screen.queryByText('No matching packs or puzzles')).toBeNull();
  expect(screen.getByTestId('content-more-published')).toBeTruthy();
  setPage(2);
  flush();
  expect(screen.queryByText('No matching packs or puzzles')).toBeNull();
  setPage(3);
  flush();
  expect(field).toHaveValue('easy');
  expect(screen.queryByTestId('content-starter-packs')).toBeNull();
  expect(screen.getByTestId('content-published-revision-1')).toBeTruthy();
  setPage(4);
  flush();
  expect(screen.getByTestId('content-bundled-bundled-1').textContent).toContain(
    '2 of 5 solved · Easy'
  );
});

for (const render of [renderPlace, renderWide]) {
  test(
    'search pack history and reopen either progress state with ' + render.name,
    () => {
      const opened: string[] = [];
      const pack = { title: 'Weekend counts', completed: 1, total: 2 };
      render('history', {
        attempts: [
          {
            id: 'a',
            title: 'Seven',
            completed: false,
            pack,
            difficulty: 'Easy',
          },
          { id: 'b', title: 'Nine', completed: true, pack },
          { id: 'c', title: 'Seven', completed: true },
        ],
        onOpenAttempt: (id) => opened.push(id),
      });
      const field = screen.getByLabelText('Search puzzle history');
      const search = (value: string) => {
        fireEvent.input(field, { target: { value } });
        flush();
      };
      const select = (name: string) => {
        fireEvent.click(screen.getByRole('radio', { name }));
        flush();
      };
      search('  WEEKend   seven easy ');
      expect(screen.queryByTestId('content-library-solved')).toBeNull();
      fireEvent.click(screen.getByTestId('content-attempt-a'));
      select('Solved');
      expect(screen.getByText('No matching puzzles')).toBeTruthy();
      search('counts');
      expect(screen.queryByTestId('content-library-continue')).toBeNull();
      expect(screen.queryByTestId('content-attempt-c')).toBeNull();
      fireEvent.click(screen.getByTestId('content-attempt-b'));
      expect(opened).toEqual(['a', 'b']);
      expect(
        screen.getByTestId('content-history-solved').textContent
      ).toContain('2');
      select('In progress');
      search('');
      expect(screen.queryByTestId('content-library-solved')).toBeNull();
      select('All');
      expect(screen.getByTestId('content-attempt-c')).toBeTruthy();
    }
  );
}

test('an active search includes attempts arriving during sync', () => {
  const [syncing, setSyncing] = createSignal(true);
  renderWide('history', {
    get syncing() {
      return syncing();
    },
    get attempts() {
      return syncing() ? VIEW.attempts.slice(0, 1) : VIEW.attempts;
    },
  });
  fireEvent.input(screen.getByLabelText('Search puzzle history'), {
    target: { value: 'nine' },
  });
  flush();
  expect(screen.queryByText('No matching puzzles')).toBeNull();
  setSyncing(false);
  flush();
  expect(screen.getByTestId('content-attempt-attempt-2')).toBeTruthy();
  expect(screen.queryByTestId('content-attempt-attempt-1')).toBeNull();
});

test('a synced attempt updates the visible progress and difficulty without replacing the card', () => {
  const [completed, setCompleted] = createSignal(1);
  renderWide('history', {
    get attempts() {
      return [
        {
          id: 'active',
          title: 'Seven',
          completed: completed() === 3,
          difficulty: completed() === 1 ? 'Easy' : 'Medium',
          pack: { title: 'Weekend counts', completed: completed(), total: 3 },
        },
      ];
    },
  });
  const card = screen.getByTestId('content-attempt-active');
  expect(card.textContent).toContain('1\u00a0of\u00a03');
  expect(card.textContent).toContain('Easy');
  setCompleted(2);
  flush();
  expect(screen.getByTestId('content-attempt-active')).toBe(card);
  expect(card.textContent).toContain('2\u00a0of\u00a03');
  expect(card.textContent).toContain('Medium');
  setCompleted(3);
  flush();
  expect(screen.queryByTestId('content-library-continue')).toBeNull();
  expect(screen.getByTestId('content-attempt-active').textContent).toContain(
    'Solved · 3\u00a0of\u00a03'
  );
});

for (const render of [renderPlace, renderWide]) {
  test(
    'bookmarks retry, filter by progress and include older attempts with ' +
      render.name,
    () => {
      const [failed, fail] = createSignal(true);
      const [earlier, show] = createSignal(false);
      const opened: string[] = [];
      render('history', {
        get attempts() {
          return [
            { id: 'a', title: 'Start', completed: false },
            { id: 'b', title: 'Next', completed: true },
            ...(earlier()
              ? [{ id: 'c', title: 'Earlier', completed: true }]
              : []),
          ];
        },
        bookmarks: {
          available: true,
          ready: () => true,
          loadFailed: failed,
          retry: () => fail(false),
          has: (id) => id !== 'b',
        },
        onOpenAttempt: (id) => opened.push(id),
      });
      const filter = () => {
        fireEvent.click(screen.getByTestId('content-history-bookmarks'));
        flush();
      };
      expect(screen.getByText('Retry loading bookmarks')).toBeTruthy();
      filter();
      expect(screen.getByText('Bookmarked')).toBeTruthy();
      filter();
      expect(screen.getByTestId('content-attempt-a')).toBeTruthy();
      expect(screen.queryByTestId('content-attempt-b')).toBeNull();
      fireEvent.click(screen.getByRole('radio', { name: 'Solved' }));
      flush();
      expect(screen.queryByTestId('content-attempt-a')).toBeNull();
      show(true);
      flush();
      fireEvent.click(screen.getByTestId('content-attempt-c'));
      expect(opened).toEqual(['c']);
      filter();
      expect(screen.getByTestId('content-attempt-b')).toBeTruthy();
    }
  );
}
