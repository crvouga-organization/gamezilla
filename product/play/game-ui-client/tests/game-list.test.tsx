import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameLobbyScreen } from '@product/game-ui-client/game-lobby';
import {
  GameListEmpty,
  GameListPage,
  GameListRow,
} from '@product/game-ui-client/game-result/completion';
import { GameListVisit } from '@product/game-ui-client/return-to-game';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function mountArchive() {
  const [game, change] = createSignal('one');
  const [active, visit] = createSignal(true);
  const [detail, open] = createSignal(false);
  const { container } = renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 640 }}>
      <Show when={active()}>
        <GameListVisit gameId={game()}>
          <Show
            when={detail()}
            fallback={
              <GameLobbyScreen screenId="game-history">
                <GameListRow
                  title="Summer cup"
                  open={() => open(true)}
                  testId="cup"
                />
              </GameLobbyScreen>
            }
          >
            <GameListPage kind="tournaments" scope="summer" title="Standings">
              <GameListRow title="Avery" value="3 points" testId="player" />
            </GameListPage>
          </Show>
        </GameListVisit>
      </Show>
    </TaskContext>
  ));
  function scroller() {
    flush();
    return present(
      container.querySelector('[data-component="ScrollViewContent"]')
        ?.parentElement,
      'list scroller'
    );
  }
  const remember = (top: number) => {
    const element = scroller();
    element.scrollTop = top;
    fireEvent.scroll(element);
  };
  return { scroller, remember, open, change, visit };
}

test('archive and standings remember independent offsets only within the same game visit', () => {
  const { scroller, remember, open, change, visit } = mountArchive();
  remember(387);
  fireEvent.click(screen.getByTestId('cup'));
  expect(scroller().scrollTop).toBe(0);
  expect(screen.queryByRole('button', { name: /Avery/ })).toBeNull();
  remember(125);
  open(false);
  expect(scroller().scrollTop).toBe(387);
  open(true);
  expect(scroller().scrollTop).toBe(125);
  open(false);
  expect(scroller().scrollTop).toBe(387);
  change('two');
  expect(scroller().scrollTop).toBe(0);
  change('one');
  expect(scroller().scrollTop).toBe(387);
  visit(false);
  flush();
  visit(true);
  expect(scroller().scrollTop).toBe(0);
});

const STILL = {
  clock: { now: () => 0 },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

test('an initial read waits before showing retry, then announces the actual empty result', () => {
  const [pending, wait] = createSignal(true);
  const [failed, fail] = createSignal(true);
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext>
        <GameListEmpty
          title="No results"
          body="Play a game"
          pending={pending()}
          failure={
            failed()
              ? {
                  title: 'Read failed',
                  retry: () => Promise.resolve(fail(false)),
                }
              : undefined
          }
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.queryByText('No results')).toBeNull();
  expect(screen.queryByText('Read failed')).toBeNull();
  wait(false);
  flush();
  expect(screen.getByText('Read failed')).toBeTruthy();
  fireEvent.click(screen.getByText('Try again'));
  flush();
  expect(screen.getByRole('status').textContent).toContain('No results');
});
