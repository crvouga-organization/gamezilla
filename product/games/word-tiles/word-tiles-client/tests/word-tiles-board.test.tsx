import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { VisitSession } from '@product/space-ui-client/testing';
import {
  createWordTilesBoard,
  WordTilesBoard,
} from '@product/word-tiles-client/word-tiles-board';
import { wordTilesFrame } from '@product/word-tiles-client/word-tiles-frame';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const START = encodePosition(newPosition(2, 'enable1.90ef7a729517'));

function board(
  hand: string | null,
  interactive = true,
  position = START,
  seats?: GameBoardProps['seats']
) {
  const [following, setFollowing] = createSignal(false);
  const [drawToAnswer, offerDraw] = createSignal(false);
  const actions: string[] = [];
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext>
          <VisitSession access={following() ? 'following' : 'active'}>
            <WordTilesBoard
              position={position}
              seats={seats}
              orientation="white"
              interactive={interactive}
              drawToAnswer={drawToAnswer()}
              sound={false}
              syncKey={0}
              testId="wt"
              setup={null}
              hand={hand}
              committed={[]}
              commitment={null}
              onAction={(action) => actions.push(action)}
            />
          </VisitSession>
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  return { view, actions, setFollowing, offerDraw };
}

test('a draw offer gives the word button less emphasis without interrupting keyboard play', () => {
  const { view, actions, offerDraw } = board('11,0,82,98,25,77,69');
  const square = (id: string) => view.getByTestId('wt-cell-' + id);
  fireEvent.click(square('g8'));
  fireEvent.keyDown(square('g8'), { key: 'c' });
  fireEvent.keyDown(square('h8'), { key: 'a' });
  fireEvent.keyDown(square('i8'), { key: 't' });
  const play = view.getByRole('button', { name: 'Play word' });
  expect(play.dataset['variant']).toBe('solid');
  const cursor = square('j8');
  cursor.focus();
  offerDraw(true);
  flush();
  expect(play.dataset['variant']).toBe('outline');
  expect(play.dataset['intent']).toBe('neutral');
  expect(play.dataset['size']).toBe('lg');
  expect(play.hasAttribute('disabled')).toBe(false);
  expect(document.activeElement === cursor).toBe(true);
  expect(view.getByTestId('wt-status').textContent).toContain('10');
  expect(actions).toEqual([]);
  fireEvent.keyDown(cursor, { key: 'Enter' });
  expect(actions).toEqual(['play:g8=11.h8=0.i8=82']);
});

test('an exchange stays available while the draw waits and regains emphasis after the offer clears', () => {
  const { view, actions, offerDraw } = board('11,0,82,98,25,77,69');
  offerDraw(true);
  flush();
  fireEvent.click(view.getByTestId('wt-more'));
  fireEvent.click(view.getByTestId('wt-exchange'));
  const exchange = view.getByTestId('wt-exchange-confirm');
  expect(exchange.dataset['variant']).toBe('outline');
  expect(exchange.hasAttribute('disabled')).toBe(true);
  fireEvent.click(view.getByTestId('wt-rack-11'));
  expect(exchange.hasAttribute('disabled')).toBe(false);
  exchange.focus();
  offerDraw(false);
  flush();
  expect(exchange.dataset['variant']).toBe('solid');
  expect(document.activeElement === exchange).toBe(true);
  expect(actions).toEqual([]);
  fireEvent.click(exchange);
  expect(actions).toEqual(['swap:11']);
});

test('the exchange action follows the exact selection, including deselection and cancellation', () => {
  const { view, actions } = board('11,0,82,98,25,77,69');
  const tap = (id: string) => fireEvent.click(view.getByTestId('wt-' + id));
  tap('more');
  tap('exchange');
  const confirm = view.getByTestId('wt-exchange-confirm');
  expect(confirm).toBeDisabled();
  expect(confirm).toHaveAccessibleName('Exchange tiles');
  tap('rack-69');
  expect(confirm).toHaveAccessibleName('Exchange 1 tile');
  tap('rack-77');
  expect(confirm).toHaveAccessibleName('Exchange 2 tiles');
  expect(view.getByTestId('wt-rack-77')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(view.getByTestId('wt-status').textContent).toContain(
    'Ends turn · 0 points'
  );
  tap('rack-69');
  expect(view.getByTestId('wt-rack-69')).toHaveAttribute(
    'aria-pressed',
    'false'
  );
  expect(confirm).toHaveAccessibleName('Exchange 1 tile');
  tap('exchange-cancel');
  expect(view.queryByTestId('wt-exchange-confirm')).toBeNull();
  expect(view.getByTestId('wt-rack-77')).toHaveAttribute(
    'aria-pressed',
    'false'
  );
  expect(actions).toEqual([]);
});

test('placing tiles from the rack and playing sends one proposal', () => {
  const { view, actions } = board('11,0,82,98,25,77,69');
  for (const [tile, cell] of [
    ['11', 'g8'],
    ['0', 'h8'],
    ['82', 'i8'],
  ] as const) {
    fireEvent.click(view.getByTestId(`wt-rack-${tile}`));
    fireEvent.click(view.getByTestId(`wt-cell-${cell}`));
  }
  expect(view.getByTestId('wt-cell-h8').getAttribute('data-state')).toBe(
    'tentative'
  );
  expect(view.getByTestId('wt-status').textContent).toContain('10');
  fireEvent.click(view.getByTestId('wt-submit'));
  expect(actions).toEqual(['play:g8=11.h8=0.i8=82']);
});

test('a placement the rules refuse cannot be played and says why', () => {
  const { view, actions } = board('11,0,82,98,25,77,69');
  fireEvent.click(view.getByTestId('wt-rack-11'));
  fireEvent.click(view.getByTestId('wt-cell-a1'));
  fireEvent.click(view.getByTestId('wt-rack-0'));
  fireEvent.click(view.getByTestId('wt-cell-b1'));
  expect(view.getByTestId('wt-status').textContent).toContain('centre');
  expect(view.getByTestId('wt-submit').hasAttribute('disabled')).toBe(true);
  expect(actions).toEqual([]);
});

test('following locks the private rack and board until control returns', () => {
  const { view, setFollowing } = board('11,0,82,98,25,77,69');
  const grid = view.getByTestId('wt');
  const place = () => {
    fireEvent.click(view.getByTestId('wt-rack-11'));
    fireEvent.click(view.getByTestId('wt-cell-h8'));
    return view.getByTestId('wt-cell-h8').getAttribute('data-state');
  };
  setFollowing(true);
  flush();
  expect(grid.hasAttribute('data-drop-board')).toBe(false);
  expect(place()).toBe('empty');
  setFollowing(false);
  flush();
  expect(grid.hasAttribute('data-drop-board')).toBe(true);
  expect(place()).toBe('tentative');
});

test('a watcher sees the board but no rack, actions or preview', () => {
  const { view } = board(null, false);
  expect(view.getByTestId('wt-cell-h8')).not.toBeNull();
  expect(view.queryByTestId('wt-rack')).toBeNull();
  expect(view.queryByTestId('wt-pass')).toBeNull();
  expect(view.queryByTestId('wt-preview')).toBeNull();
});

test('the frame shows the turn, the bag, each score and each rack', () => {
  const frame = wordTilesFrame(2);
  expect(frame.turnStatus(START, null, [], () => null)).toContain(
    '86 tiles in the bag'
  );
  expect(frame.seats.stat(START, 'black')).toEqual({
    label: 'Score',
    value: '0',
  });
  expect(frame.seats.facts(START, 'white', [])).toEqual(['7 tiles']);
});

test('the board, its actions and its controls share one draft', () => {
  const actions: string[] = [];
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext scope="content">
          {(() => {
            const session = createWordTilesBoard({
              position: START,
              orientation: 'white',
              interactive: true,
              sound: false,
              syncKey: 0,
              testId: 'game-session-board',
              setup: null,
              hand: '11,0,82,98,25,77,69',
              committed: [],
              commitment: null,
              onAction: (action) => actions.push(action),
            });
            return (
              <>
                <session.Board />
                <session.controls />
              </>
            );
          })()}
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  const slot = view.getByTestId('game-session-board-rack-11');
  const recall = view.getByTestId('game-session-board-recall');
  expect(recall.hasAttribute('disabled')).toBe(true);
  fireEvent.click(slot);
  fireEvent.click(view.getByTestId('game-session-board-cell-h8'));
  expect(slot.getAttribute('data-placed')).toBe('true');
  expect(recall.hasAttribute('disabled')).toBe(false);
  expect(view.getByTestId('game-session-board-preview')).not.toBeNull();
  fireEvent.click(slot);
  expect(
    view.getByTestId('game-session-board-cell-h8').getAttribute('data-state')
  ).not.toBe('tentative');
  fireEvent.click(view.getByTestId('game-session-board-more'));
  fireEvent.click(view.getByTestId('game-session-board-exchange'));
  expect(view.getByTestId('game-session-board-exchange-cancel')).not.toBeNull();
  fireEvent.click(view.getByTestId('game-session-board-rack-11'));
  expect(view.queryByTestId('game-session-board-submit')).toBeNull();
  fireEvent.click(view.getByTestId('game-session-board-exchange-confirm'));
  expect(actions).toEqual(['swap:11']);
});

test('passing is available through more actions', () => {
  const { view, actions } = board('11,0,82,98,25,77,69');
  fireEvent.click(view.getByTestId('wt-more'));
  fireEvent.click(view.getByTestId('wt-pass'));
  expect(actions).toEqual(['pass']);
});

// regression: word-tiles-separated-turn-controls
test('CAT editing and exchange share the rack work area after the grid', () => {
  const { view } = board('11,0,82,98,25,77,69');
  const work = view
    .getByTestId('wt-submit')
    .closest('[data-component="WordTileWorkbench"]');
  fireEvent.click(view.getByTestId('wt-more'));
  for (const action of [
    'recall',
    'undo',
    'redo',
    'shuffle',
    'pass',
    'exchange',
  ]) {
    expect(work?.contains(view.getByTestId(`wt-${action}`))).toBe(true);
  }
  expect(work?.compareDocumentPosition(view.getByTestId('wt'))).toBe(2);
});

// regression: word-tiles-unreadable-no-recovery
test('wt2 unreadable input links to the public app version screen', () => {
  const { view } = board(null, false, 'wt2|not-a-position');
  const reload = view.getByRole('link', { name: 'Check app version' });
  expect(reload.getAttribute('href')).toBe('/more/about');
  expect(view.queryByTestId('wt-rack')).toBeNull();
});

// regression: word-tiles-hidden-turn-choices
// regression: word-tiles-phone-action-overload
test('literal CAT rack keeps primary exposed and secondary tools discoverable with focus recovery', () => {
  const { view } = board('11,0,82,98,25,77,69');
  const more = view.getByRole('button', { name: 'More actions' });
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(view.queryByTestId('wt-pass')).toBeNull();
  expect(view.getByTestId('wt-submit')).not.toBeNull();
  fireEvent.click(view.getByTestId('wt-rack-11'));
  fireEvent.click(view.getByTestId('wt-cell-h8'));
  fireEvent.click(view.getByTestId('wt-rack-11'));
  expect(view.getByTestId('wt-cell-h8').getAttribute('data-state')).toBe(
    'empty'
  );
  fireEvent.click(more);
  expect(more.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(view.getByTestId('wt-undo'));
  expect(view.getByTestId('wt-cell-h8').getAttribute('data-state')).toBe(
    'tentative'
  );
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(more);
  fireEvent.click(more);
  fireEvent.keyDown(view.getByTestId('wt-redo'), { key: 'Escape' });
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(more);
});

test('the blank summary names the players the table names', () => {
  const { view } = board('11,0,82,98,25,77,69', true, START, [
    { side: 'white', name: 'avery' },
    { side: 'black', name: 'jordan_plays' },
  ]);
  fireEvent.click(view.getByTestId('wt-rack-11'));
  fireEvent.click(view.getByTestId('wt-cell-g8'));
  fireEvent.click(view.getByTestId('wt-rack-98'));
  fireEvent.click(view.getByTestId('wt-cell-h8'));
  expect(view.getByTestId('wt-blank-context').textContent).toContain(
    'Scores: avery 0, jordan_plays 0'
  );
});

test('opening match h8 blank keeps scores and neighbors, cancels only the blank and restores focus', () => {
  const { view, actions } = board('11,0,82,98,25,77,69');
  fireEvent.click(view.getByTestId('wt-rack-11'));
  fireEvent.click(view.getByTestId('wt-cell-g8'));
  const square = view.getByTestId('wt-cell-h8');
  const open = () => {
    fireEvent.click(view.getByTestId('wt-rack-98'));
    square.focus();
    fireEvent.click(square);
  };
  open();
  expect(view.getByTestId('wt-blank-context').textContent).toContain(
    'Blank at h8. Scores: Amber 0, Teal 0'
  );
  expect(
    view.getByRole('group', {
      name: 'Nearby squares; outlined square is your blank',
    }).textContent
  ).toContain('C');
  fireEvent.click(view.getByRole('button', { name: 'Cancel blank placement' }));
  expect(view.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(square);
  expect(square.getAttribute('data-state')).toBe('empty');
  expect(view.getByTestId('wt-cell-g8').getAttribute('data-state')).toBe(
    'tentative'
  );
  open();
  fireEvent.keyDown(view.getByTestId('wt-blank-A'), { key: 'Escape' });
  expect(view.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(square);
  open();
  fireEvent.keyDown(view.getByTestId('wt-blank-A'), { key: 'a' });
  expect(document.activeElement).toBe(square);
  expect(square.getAttribute('aria-label')).toContain('blank as A');
  fireEvent.click(view.getByTestId('wt-rack-82'));
  fireEvent.click(view.getByTestId('wt-cell-i8'));
  fireEvent.click(view.getByTestId('wt-submit'));
  expect(actions).toEqual(['play:g8=11.h8=98A.i8=82']);
});
