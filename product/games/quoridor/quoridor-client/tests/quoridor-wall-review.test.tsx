import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  quoridorHillRules,
  quoridorRules,
} from '@product/quoridor-shared/quoridor-rules';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { QuoridorBoard } from '../src/quoridor-board';

type ReviewOptions = {
  completedPly?: number;
  line?: string;
  aborted?: boolean;
  interactive?: boolean;
  log?: readonly (string | undefined)[];
};

function reviewActions(hill: boolean, options: ReviewOptions) {
  const line = hill
    ? 'd5v e5h e8 h5 e2 b5 e7 g5 e3 c5 e6 f5 e4 c6 e7 g5 e5'
    : 'd4h e6h f1 d9 g1 c9 g2 b9 g3 a9 g4 b9 g5 a9 g6 b9 g7 a9 g8 b9 g9';
  return (options.line ?? line).split(' ').slice(0, options.completedPly);
}

function recordedLog(
  shown: readonly RecordedMove[],
  log: readonly (string | undefined)[]
) {
  return log.map((action, index) => {
    const { before = '', after = '', label = '' } = shown[index] ?? {};
    return action === undefined
      ? { before, after, label }
      : { before, after, label, action };
  });
}

function mount(
  mode: 'classic' | 'hill',
  source: 'local' | 'matched' | 'missing',
  options: ReviewOptions = {}
) {
  const rules = mode === 'hill' ? quoridorHillRules : quoridorRules;
  const actions = reviewActions(mode === 'hill', options);
  const position = rules.replay(actions, actions.length);
  const moves = rules.moves(position, '', []);
  const [ply, seek] = createSignal(moves.length);
  let reads = 0;
  const history = () => {
    reads++;
    if (source === 'missing') return undefined;
    const shown = moves.slice(0, ply());
    if (options.log) return recordedLog(shown, options.log);
    return source === 'local'
      ? shown
      : shown.map((move) => ({ ...move, label: 'Recorded move' }));
  };
  const { clock, timers } = createHarnessClock();
  const sent: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <QuoridorBoard
          position={moves[ply() - 1]?.after ?? rules.initial()}
          playedMoves={history()}
          completedReplay={
            options.aborted
              ? false
              : options.completedPly === undefined
                ? undefined
                : ply() === options.completedPly
          }
          orientation="white"
          interactive={options.interactive ?? false}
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
  return { view, click, seek, sent, reads: () => reads };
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
  click('North gold diamond distance 8→9');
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
  view.getByRole('button', { name: 'Previous wall' }).focus();
  click('Previous wall');
  expect(view.getByRole('button', { name: 'Previous wall' })).toBeDisabled();
  expect(view.getByRole('button', { name: 'Next wall' })).toHaveFocus();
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
  click('East black square distance 4');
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

for (const [mode, source, wall] of [
  ['classic', 'local', 'Wall starts above d4'],
  ['hill', 'matched', 'Wall starts to the right of d5'],
] as const) {
  test(
    mode + ' reviews a race ended before the goal only at the last replay move',
    () => {
      const { view, click, seek, sent } = mount(mode, source, {
        completedPly: 3,
      });
      click('Review wall detours');
      expect(view.getByRole('dialog').textContent).toContain(wall);
      seek(2);
      flush();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(view.queryByTestId('race-review-walls')).toBeNull();
      seek(3);
      flush();
      expect(view.getByTestId('race-review-walls')).toBeTruthy();
      expect(sent).toEqual([]);
      view.unmount();
    }
  );
}

test('live and waiting boards hide detours even with a valid wall history', () => {
  for (const interactive of [true, false]) {
    const { view, seek } = mount('classic', 'matched', { interactive });
    seek(3);
    flush();
    expect(view.queryByTestId('race-review-walls')).toBeNull();
    view.unmount();
  }
});

test('an early ending requires a complete public log matching the position', () => {
  for (const log of [
    [],
    ['d4h'],
    ['d4h', 'bad'],
    ['d4h', undefined],
    ['d4h', 'd9'],
  ]) {
    const { view } = mount('classic', 'local', { completedPly: 2, log });
    expect(view.queryByTestId('race-review-walls')).toBeNull();
    view.unmount();
  }
});

const classicRetry =
  'e2 e8 e3 e9 e4 d9 e5 e9 e6 d9 e7 e9 e8 a1h e7 c1h e8 e1h d9';

test('Classic retries the recorded move, accepts an alternate jump and closes on rewind', () => {
  const { view, click, seek, sent } = mount('classic', 'local', {
    line: classicRetry,
  });
  click('Retry missed moves');
  const dialog = () => view.getByRole('dialog').textContent;
  expect(dialog()).toContain('Move 14 · North gold diamond');
  expect(dialog()).toContain('from e8 to d9');
  click('Show one solution');
  expect(dialog()).toContain('Wall starts above d8');
  click('Try again');
  click('Next position');
  expect(dialog()).toContain('Move 15 · South red circle');
  expect(dialog()).toContain('Reach row 9');
  fireEvent.click(view.getByTestId('race-retry-action-e7'));
  flush();
  expect(dialog()).toContain('e7 misses the win');
  fireEvent.click(view.getByTestId('race-retry-action-f9'));
  flush();
  expect(dialog()).toContain('reached the opposite row on f9');
  view.getByRole('button', { name: 'Previous position' }).focus();
  click('Previous position');
  expect(
    view.getByRole('button', { name: 'Previous position' })
  ).toBeDisabled();
  expect(view.getByRole('button', { name: 'Next position' })).toHaveFocus();
  expect(dialog()).toContain('from e8 to d9');
  seek(18);
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('race-tactics')).toBeNull();
  expect(sent).toEqual([]);
  view.unmount();
});

test('Hill retries a wall in a matched record ended before the goal', () => {
  const { view, click, sent } = mount('hill', 'matched', {
    line: 'e2 b5 e8 h5 e3 c5 e7 g5 a1h d5 e6 f5 e4',
    completedPly: 13,
  });
  click('Retry missed moves');
  const dialog = () => view.getByRole('dialog').textContent;
  expect(dialog()).toContain(
    'West gold diamond can take the hill from d5 to e5'
  );
  const press = (id: string) => {
    fireEvent.click(view.getByTestId('race-retry-' + id));
    flush();
  };
  press('action-e4');
  expect(dialog()).toContain('Try again.');
  press('coordinates');
  press('mode-v');
  press('action-d5v');
  press('wall-commit');
  expect(dialog()).toContain('West gold diamond can no longer win on e5');
  expect(sent).toEqual([]);
  view.unmount();
});

test('live, aborted and unverified records never offer retries', () => {
  for (const options of [
    { interactive: true },
    { aborted: true },
    { log: [] },
    { log: ['e2'] },
  ]) {
    const { view } = mount('classic', 'matched', {
      line: classicRetry,
      ...options,
    });
    expect(view.queryByTestId('race-tactics')).toBeNull();
    view.unmount();
  }
  const { view } = mount('classic', 'missing', { line: classicRetry });
  expect(view.queryByTestId('race-tactics')).toBeNull();
  view.unmount();
});

test('a Mini replay shares its public log between retry and wall review', () => {
  const actions = 'b2h d5 d1 d4 d2 e4 d3 e5 d4 e4 c4'.split(' ');
  const position = `quoridor:2:classic:5:2:${actions.join(',')}`;
  const moves = quoridorRules.moves(position, '', []);
  const { clock, timers } = createHarnessClock();
  let reads = 0;
  const history = () => {
    reads++;
    return moves;
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <QuoridorBoard
          position={position}
          playedMoves={history()}
          completedReplay
          orientation="white"
          interactive={false}
          syncKey={0}
          testId="mini"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(view.getByTestId('mini-tactics')).toBeTruthy();
  fireEvent.click(view.getByTestId('mini-review-walls'));
  flush();
  const dialog = view.getByRole('dialog');
  expect(dialog.querySelectorAll('[data-cell]')).toHaveLength(25);
  expect(reads).toBe(1);
  view.unmount();
});

test('active and aborted boards leave the move log unread', () => {
  for (const options of [{ interactive: true }, { aborted: true }]) {
    const { view, reads } = mount('classic', 'matched', options);
    expect(reads()).toBe(0);
    view.unmount();
  }
});

test('compare-routes remounts fresh when review controls appear at game end so the centered button never shifts', () => {
  const actions = reviewActions(true, {});
  const position = quoridorHillRules.replay(actions, actions.length);
  const moves = quoridorHillRules.moves(position, '', []);
  const [ply, setPly] = createSignal(moves.length - 1);
  const [interactive, setInteractive] = createSignal(true);
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <QuoridorBoard
          position={moves[ply() - 1]?.after ?? quoridorHillRules.initial()}
          playedMoves={moves.slice(0, ply())}
          orientation="white"
          interactive={interactive()}
          syncKey={0}
          testId="hill"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));

  const before = view.getByTestId('compare-routes');
  expect(view.queryByTestId('hill-review-walls')).toBeNull();

  setPly(moves.length);
  setInteractive(false);
  flush();

  expect(view.getByTestId('hill-review-walls')).toBeTruthy();
  const after = view.getByTestId('compare-routes');
  expect(after).not.toBe(before);
  view.unmount();
});
