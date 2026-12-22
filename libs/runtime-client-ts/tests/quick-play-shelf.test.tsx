import { afterEach, expect, test } from 'bun:test';
import { QuickPlayGames } from '@libs/runtime-client-ts/quick-play-games';
import { QuickPlayShelfView } from '@libs/spaces-client-ts/quick-play-shelf-view';
import { SpacesScreenView } from '@libs/spaces-client-ts/spaces-screen-view';
import { LOBBY_SPACES } from '@libs/spaces-client-ts/spaces-story.example';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { OpeningHandles } from '@libs/test-ids-shared-ts/opening-handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const PHONE = { width: 390, height: 844 };

function mount(view: () => JSX.Element): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={PHONE} collection={PHONE}>
        <QuickPlayGames>{view()}</QuickPlayGames>
      </TaskContext>
    </ClockProvider>
  ));
}

function mountShelf() {
  const played: string[] = [];
  const [opening, setOpening] = createSignal<string>();
  mount(() => (
    <QuickPlayShelfView
      opening={opening()}
      onPlay={(game, kind) => played.push(`${game}:${kind}`)}
    />
  ));
  return { played, setOpening };
}

const tile = (game: string) =>
  screen.getByTestId(OpeningHandles.quickPlay(game));
const choose = (kind: string) =>
  fireEvent.click(screen.getByTestId(OpeningHandles.quickPlayWith(kind)));
const order = () =>
  screen
    .getAllByTestId(/^quick-play-(?!with-)/)
    .map((each) => each.getAttribute('data-game'));

test('ten games stand on the shelf, each one press from what it can start', () => {
  const { played } = mountShelf();
  expect(order()).toHaveLength(10);
  for (const game of ['chess', 'sokoban']) fireEvent.click(tile(game));
  expect(played).toEqual(['chess:computer', 'sokoban:puzzle']);
  expect(tile('chess')).toHaveAccessibleName('Play Chess against the computer');
  expect(tile('sokoban')).toHaveAccessibleName('Solve a Sokoban puzzle');
});

test('choosing people or puzzles moves no game and stills those it does not suit', () => {
  const { played } = mountShelf();
  const before = order();
  choose('person');
  flush();
  expect(order()).toEqual(before);
  expect(tile('sokoban')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(tile('sokoban'));
  fireEvent.click(tile('chess'));
  choose('puzzle');
  flush();
  expect(order()).toEqual(before);
  fireEvent.click(tile('pong'));
  fireEvent.click(tile('word-tiles'));
  expect(played).toEqual(['chess:person', 'word-tiles:puzzle']);
});

test('a choice and a press carried over from the first screen start together', () => {
  const { played } = mountShelf();
  choose('person');
  fireEvent.click(tile('chess'));
  expect(played).toEqual(['chess:person']);
});

test('the game on its way open is marked busy in place', () => {
  const { setOpening } = mountShelf();
  setOpening('hearts');
  flush();
  expect(tile('hearts')).toHaveAttribute('aria-busy', 'true');
  expect(tile('chess')).not.toHaveAttribute('aria-busy');
});

test.each([
  ['no spaces', []],
  ['spaces', LOBBY_SPACES],
])('with %s the games come first and share one scroll with the list', (_, spaces) => {
  mount(() => (
    <SpacesScreenView
      status="ready"
      hostedCount={0}
      spaces={spaces}
      showDiscover
      play={<QuickPlayShelfView onPlay={() => undefined} />}
      accountAction={<Narrative purpose="annotation">Later</Narrative>}
      onStartSpace={() => Promise.resolve()}
      onOpenSpace={() => undefined}
    />
  ));
  const scroller = tile('chess').closest(
    '[data-component="ScreenBodyScrollView"]'
  );
  const later = screen.getByText('Later');
  expect(scroller?.contains(later)).toBe(true);
  expect(
    tile('chess').compareDocumentPosition(later) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(screen.getByTestId(Handles.spaceStart)).toBeDefined();
  expect(screen.getByText('Ads never interrupt a game.')).toBeDefined();
});
