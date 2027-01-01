import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { playedPuzzles } from '@product/game-puzzle-client/content-story-attempts.example';
import { COUNTING_CONTENT } from '@product/game-puzzle-client/content-story-counting.example';
import { savedAttempts } from '@product/game-puzzle-client/puzzle-packs-library-rows';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { CONTENT_PAGE_SIZE } from '@product/game-puzzle-shared/content-query-scope';
import { indexPacks } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import type { Screen } from './puzzle-packs-library-fixtures';
import {
  buttonNamed,
  PLACES,
  renderLibrary,
  renderPlace,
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

type Mode = ContentAttempt['mode'];

function attemptLists(modes: Mode[]) {
  const play = playedPuzzles(
    modes.map((mode, i) => ({
      mode,
      source: { id: `${mode}-${i + 1}`, document_id: `doc-${i + 1}` },
      counts: [0],
    }))
  );
  const content = { documents: [], drafts: [], revisions: [] };
  const index = indexPacks(content, play);
  return (mode: Mode, limit = CONTENT_PAGE_SIZE) =>
    savedAttempts({
      mode,
      limit,
      game: COUNTING_CONTENT,
      content,
      play,
      index,
      text: { title: () => '', description: () => '' },
    });
}

test('Build opens the only cached playtest after a full page of ordinary attempts', () => {
  const rows = attemptLists([
    ...Array<Mode>(CONTENT_PAGE_SIZE).fill('ordinary'),
    'playtest',
  ]);
  const [place, open] = createSignal<typeof VIEW.place>({
    screen: 'creations',
  });
  renderLibrary({
    ...VIEW,
    get place() {
      return place();
    },
    onOpen: open,
    attempts: rows('ordinary'),
    playtests: rows('playtest'),
    more: { ...VIEW.more, attempts: true },
  });
  fireEvent.click(screen.getByTestId('content-library-tab-playtests'));
  flush();
  expect(screen.getByTestId('content-library-playtests')).toBeTruthy();
  expect(screen.getAllByTestId(/^content-attempt-/)).toHaveLength(1);
  expect(
    screen.getByTestId(
      `content-attempt-attempt-playtest-${CONTENT_PAGE_SIZE + 1}`
    )
  ).toBeTruthy();
});

test('each mode keeps complete ordered pages through both boundaries', () => {
  const count = 2 * CONTENT_PAGE_SIZE + 1;
  const rows = attemptLists(
    Array.from({ length: count }, (): Mode[] => ['ordinary', 'playtest']).flat()
  );
  for (const mode of ['ordinary', 'playtest'] as const) {
    const expected = Array.from(
      { length: count },
      (_, i) => `attempt-${mode}-${i * 2 + (mode === 'ordinary' ? 1 : 2)}`
    );
    for (const pages of [1, 2, 3]) {
      const limit = pages * CONTENT_PAGE_SIZE;
      expect(rows(mode, limit).map((row) => row.id)).toEqual(
        expected.slice(0, limit)
      );
    }
  }
});

test('Build keeps Playtests reachable while earlier attempts may still arrive', () => {
  renderPlace('creations', {
    playtests: [],
    more: { ...VIEW.more, attempts: true },
  });
  expect(
    screen.getByTestId('content-library-tab-playtests').textContent
  ).not.toContain('0');
  cleanup();
  renderPlace('creations', { playtests: [] });
  expect(screen.queryByTestId('content-library-tab-playtests')).toBeNull();
});

for (const place of ['history', 'playtests'] as const) {
  test(`${place} reaches the first match after two pages of the other mode`, () => {
    const match = place === 'history' ? 'ordinary' : 'playtest';
    const other = place === 'history' ? 'playtest' : 'ordinary';
    const boundary = 2 * CONTENT_PAGE_SIZE;
    const rows = attemptLists([...Array<Mode>(boundary).fill(other), match]);
    const [otherRows, loadMore] = createSignal(rows(other));
    const [matches, loadMatch] = createSignal<typeof VIEW.attempts>([]);
    let requests = 0;
    renderPlace(place, {
      get attempts() {
        return match === 'ordinary' ? matches() : otherRows();
      },
      get playtests() {
        return match === 'playtest' ? matches() : otherRows();
      },
      get more() {
        return { ...VIEW.more, attempts: matches().length === 0 };
      },
      onMoreAttempts: () => {
        requests++;
        if (requests === 1) loadMore(rows(other, boundary));
        else loadMatch(rows(match));
      },
    });
    for (const page of [1, 2]) {
      for (const observer of observers.splice(0))
        observer.callback([{ isIntersecting: true }]);
      flush();
      expect(requests).toBe(page);
    }
    expect(
      screen.getByTestId(`content-attempt-attempt-${match}-${boundary + 1}`)
    ).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
}

// regression: library-creation-before-continue
// regression: content-library-create-off-screen
test('Build leads with creating, then the drafts, then the playtests', () => {
  const opened: Screen[] = [];
  const created: string[] = [];
  renderPlace('creations', {
    onOpen: (place) => opened.push(place.screen),
    onCreate: (kind) => created.push(kind),
  });
  const rows = [...document.querySelectorAll('[data-component="MenuRow"]')].map(
    (row) => row.getAttribute('data-testid')
  );
  expect(rows).toEqual([
    'content-create-puzzle',
    'content-create-pack',
    'content-library-tab-playtests',
  ]);
  fireEvent.click(screen.getByTestId('content-create-puzzle'));
  fireEvent.click(screen.getByTestId('content-create-pack'));
  fireEvent.click(screen.getByTestId('content-library-tab-playtests'));
  expect(created).toEqual(['puzzle', 'pack']);
  expect(opened).toEqual(['playtests']);
  const draft = screen.getByTestId('content-draft-draft-1');
  for (const create of ['content-create-puzzle', 'content-create-pack'])
    expect(
      screen.getByTestId(create).compareDocumentPosition(draft) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
});

test('creating is one named state: a spinner on its row, the others waiting', () => {
  renderPlace('creations', { create: { status: 'creating', kind: 'pack' } });
  const disabled = (testid: string) => buttonNamed(testid).disabled;
  expect(
    screen
      .getByTestId('content-create-pack')
      .querySelector('[data-component="Spinner"]')
  ).not.toBeNull();
  expect(
    screen
      .getByTestId('content-create-puzzle')
      .querySelector('[data-component="Spinner"]')
  ).toBeNull();
  for (const row of [
    'content-library-tab-playtests',
    'content-create-puzzle',
    'content-create-pack',
  ])
    expect(disabled(row)).toBe(true);
});

test('a draft that could not be created is said on every screen, with its retry', () => {
  for (const place of PLACES) {
    const retried: string[] = [];
    renderPlace(place, {
      create: { status: 'failed', kind: 'pack', message: 'No room left.' },
      onCreate: (kind) => retried.push(kind),
    });
    const notice = screen.getByTestId('content-create-failed');
    expect(notice.textContent).toContain('Your draft was not created');
    expect(notice.textContent).toContain('No room left.');
    fireEvent.click(
      present(notice.querySelector('button'), 'the retry button')
    );
    expect(retried).toEqual(['pack']);
    cleanup();
  }
});

test('someone who may not create is told so instead of the create rows', () => {
  renderPlace('creations', {
    createDenial: {
      subject: 'permission',
      title: 'Sign in to create puzzles',
      dataSet: { testid: 'permission-denial', reason: 'requires_account' },
    },
  });
  expect(screen.queryByTestId('content-create-puzzle')).toBeNull();
  expect(screen.queryByTestId('content-create-pack')).toBeNull();
  expect(screen.getByTestId('permission-denial').textContent).toContain(
    'Sign in to create puzzles'
  );
});
