import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SessionState } from '@platform/ui-semantic-client/semantic-session';
import { PuzzlePackStageScreenView } from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import type { PuzzlePackAttemptPlace } from '@product/puzzle-draft-client/content-places';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { StageProviders } from '../puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

type Options = {
  complete?: boolean;
  playtest?: boolean;
  readOnly?: boolean;
  following?: boolean;
  available?: boolean;
  board?: boolean;
};

function bookmarkState(available: boolean) {
  const [saved, setSaved] = createSignal<string | null>(null);
  const [loadFailed, setLoadFailed] = createSignal(false);
  const [failed, setFailed] = createSignal<string | null>(null);
  const [ready, setReady] = createSignal(true);
  const toggle = mock((id: string) => {
    setSaved((current) => (current === id ? null : id));
    setFailed(null);
  });
  const retry = mock(() => setLoadFailed(false));
  const marks = {
    available,
    has: (id: string) => saved() === id,
    ready,
    loadFailed,
    retry,
    failed: (id: string) => failed() === id,
    toggle,
  };
  return { marks, setLoadFailed, setFailed, setReady };
}

function mount(options: Options = {}) {
  const state = bookmarkState(options.available ?? true);
  const [id, setId] = createSignal('attempt-1');
  const [place, setPlace] = createSignal<PuzzlePackAttemptPlace>({
    screen: options.board ? 'attempt' : 'progress',
  });
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      <SessionState
        value={{
          content: null,
          readOnly: !!options.readOnly,
          following: !!options.following,
        }}
      >
        <PuzzlePackStageScreenView
          status="ready"
          place={place()}
          onOpen={setPlace}
          attempt={{
            id: id(),
            sourceId: 'revision-1',
            packRevisionId: 'pack-1',
            title: 'Two crates',
            difficulty: 'Easy',
            description: 'Push each crate onto a goal.',
          }}
          bookmarks={state.marks}
          pack={{ title: 'Warehouse basics', position: 3, total: 4 }}
          playtest={!!options.playtest}
          saving={false}
          changeError={null}
          complete={!!options.complete}
          rulesChanged={false}
          unopenable={false}
          onRetryChange={() => undefined}
          onReturnToLibrary={() => undefined}
        />
      </SessionState>
    </StageProviders>
  ));
  return { ...state, setId };
}

const bookmark = () => screen.getByTestId('content-attempt-bookmark');

test.each([false, true])(
  'Progress toggles only the displayed attempt when solved is %s',
  (complete) => {
    const view = mount({ complete, board: true });
    expect(screen.queryByTestId('content-attempt-bookmark')).toBeNull();
    const board = complete ? within(screen.getByRole('dialog')) : screen;
    board.getByTestId('content-open-progress').click();
    flush();
    expect(bookmark()).toHaveAccessibleName('Bookmark');
    bookmark().click();
    flush();
    expect(view.marks.toggle).toHaveBeenCalledWith('attempt-1');
    expect(bookmark()).toHaveAccessibleName('Remove bookmark');
    view.setId('attempt-2');
    flush();
    expect(bookmark()).toHaveAccessibleName('Bookmark');
    view.setId('attempt-1');
    flush();
    expect(bookmark()).toHaveAccessibleName('Remove bookmark');
    bookmark().click();
    flush();
    expect(bookmark()).toHaveAccessibleName('Bookmark');
    expect(view.marks.toggle).toHaveBeenCalledTimes(2);
  }
);

test.each([
  { playtest: true },
  { readOnly: true },
  { following: true },
  { available: false },
])('no bookmark controls on a restricted attempt %j', (options) => {
  const view = mount(options);
  view.setLoadFailed(true);
  flush();
  expect(screen.getByTestId('content-attempt-progress')).toBeInTheDocument();
  expect(screen.queryByTestId('content-attempt-bookmark')).toBeNull();
  expect(screen.queryByTestId('content-attempt-bookmark-retry')).toBeNull();
  expect(screen.queryByText('Couldn’t load bookmarks.')).toBeNull();
});

test('failed reads retry loading and failed writes stay with the affected attempt', () => {
  const view = mount();
  view.setReady(false);
  flush();
  expect(bookmark()).toBeDisabled();
  bookmark().click();
  expect(view.marks.toggle).not.toHaveBeenCalled();
  view.setLoadFailed(true);
  view.setReady(true);
  flush();
  expect(screen.getByText('Couldn’t load bookmarks.')).toBeInTheDocument();
  screen.getByRole('button', { name: 'Retry loading bookmarks' }).click();
  flush();
  expect(view.marks.retry).toHaveBeenCalledTimes(1);
  expect(bookmark()).toBeEnabled();
  const message = 'Couldn’t update this bookmark. Try again.';
  view.setFailed('attempt-1');
  flush();
  expect(screen.getByText(message)).toBeInTheDocument();
  view.setId('attempt-2');
  flush();
  expect(screen.queryByText(message)).toBeNull();
  view.setId('attempt-1');
  flush();
  bookmark().click();
  flush();
  expect(screen.queryByText(message)).toBeNull();
  expect(bookmark()).toHaveAccessibleName('Remove bookmark');
});
