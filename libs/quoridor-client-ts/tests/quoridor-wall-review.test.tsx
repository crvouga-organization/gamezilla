import { expect, test } from 'bun:test';
import {
  quoridorHillRules,
  quoridorRules,
} from '@libs/quoridor-shared-ts/quoridor-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { QuoridorBoard } from '../src/quoridor-board';
import {
  quoridorGameClient,
  quoridorHillGameClient,
} from '../src/quoridor-game-client';

function mount(
  mode: 'classic' | 'hill',
  source: 'local' | 'matched' | 'missing'
) {
  const hill = mode === 'hill';
  const client = hill ? quoridorHillGameClient : quoridorGameClient;
  const rules = hill ? quoridorHillRules : quoridorRules;
  const actions = (
    hill
      ? 'd5v e5h e8 h5 e2 b5 e7 g5 e3 c5 e6 f5 e4 c6 e7 g5 e5'
      : 'd4h e6h f1 d9 g1 c9 g2 b9 g3 a9 g4 b9 g5 a9 g6 b9 g7 a9 g8 b9 g9'
  ).split(' ');
  const position = rules.replay(actions, actions.length);
  const moves = rules.moves(position, '', []);
  const [ply, seek] = createSignal(moves.length);
  const history =
    source === 'matched'
      ? moves.map((move) => present(move.action, 'public action'))
      : actions;
  const log =
    client.presentation.reviewPublicActions && source !== 'missing'
      ? () => history.slice(0, ply())
      : undefined;
  const { clock, timers } = createHarnessClock();
  const sent: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <QuoridorBoard
          position={moves[ply() - 1]?.after ?? rules.initial()}
          publicActions={log}
          orientation="white"
          interactive={false}
          syncKey={0}
          testId="race"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={(move) => sent.push(move)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const click = (name: string) => {
    fireEvent.click(view.getByRole('button', { name }));
    flush();
  };
  return { view, click, seek, sent };
}

test('Classic switches the selected route and board before and after a wall', () => {
  const { view, click, sent } = mount('classic', 'local');
  click('Review wall detours');
  const dialog = () => view.getByRole('dialog').textContent;
  expect(dialog()).toContain(
    'Move 1 · South red circle · Wall starts above d4'
  );
  expect(dialog()).toContain('opposite row, ignoring other pawns');
  expect(dialog()).toContain('South red circle · After wall');
  click('North gold diamond, before 8, after 9');
  expect(dialog()).toContain('North gold diamond · After wall');
  const cell = () =>
    view.getByTestId('race-review-action-e9').getAttribute('aria-label');
  expect(cell()).toContain(
    'shortest route for North gold diamond, 9 steps remaining'
  );
  click('Show before');
  expect(cell()).toContain(
    'shortest route for North gold diamond, 8 steps remaining'
  );
  click('Next wall');
  expect(dialog()).toContain(
    'Move 2 · North gold diamond · Wall starts above e6'
  );
  expect(dialog()).toContain('South red circle · After wall');
  click('Previous wall');
  expect(dialog()).toContain('Move 1');
  expect(sent).toEqual([]);
  view.unmount();
});

test('matched Hill review follows the affected pawn to e5 and closes on rewind', () => {
  const { view, click, seek, sent } = mount('hill', 'matched');
  click('Review wall detours');
  const dialog = () => view.getByRole('dialog').textContent;
  expect(dialog()).toContain('Wall starts to the right of d5');
  expect(dialog()).toContain('hill at e5, ignoring other pawns');
  expect(dialog()).toContain('West gold diamond · After wall');
  expect(dialog()).toContain('4→6');
  click('Next wall');
  expect(dialog()).toContain('North green triangle · After wall');
  expect(dialog()).toContain('4→8');
  click('East black square, before 4, after 4');
  expect(dialog()).toContain('East black square · After wall');
  seek(2);
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('race-review-walls')).toBeNull();
  expect(sent).toEqual([]);
  view.unmount();
});

test('a finished board without public history offers no wall inspection', () => {
  const { view } = mount('classic', 'missing');
  expect(view.queryByTestId('race-review-walls')).toBeNull();
  view.unmount();
});
