import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  decodeConnectFour,
  encodeConnectFour,
} from '@product/connect-four-shared/connect-four';
import {
  type ConnectFourConfig,
  encodeConfigTag,
} from '@product/connect-four-shared/connect-four-config';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';
import { formatRulesAction } from '@product/connect-four-shared/connect-four-steps';
import {
  replaySteps,
  winningSteps,
} from '@product/connect-four-shared/connect-four-variants';
import { renderCompanionReview } from '@product/game-session-client/companion-review-story.example';
import { createSignal, flush, Loading } from 'solid-js';
import { ConnectFourGameBoard } from '../src/connect-four-frame';
import { connectFourPresentation } from '../src/connect-four-presentation';
import { connectFourCompanion } from '../src/connect-four-review';
import { renderOnDevice, settled } from './render';

const pop = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6,p3';
const fullRack = '611523561222603364514146102042630440033555';

function replay(record: string, opening?: number) {
  const { clock, timers } = createHarnessClock();
  const moves = connectFourRules.moves(record, '', []);
  const outcomes = [null, 'won', 'lost', 'drawn'] as const;
  const actions: string[] = [];
  const view = renderOnDevice({}, () => (
    <Loading fallback={null}>
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
          {renderCompanionReview(
            {
              outcome: outcomes[decodeConnectFour(record).result],
              presentation: {
                ...connectFourPresentation,
                id: connectFourRules.id,
              },
              moves,
              companion: connectFourCompanion,
              board: (shown) => (
                <ConnectFourGameBoard
                  interactive={false}
                  position={shown.position}
                  suggested={shown.suggested}
                  testId="rack"
                  onAction={(action) => actions.push(action)}
                />
              ),
            },
            { ply: opening ?? moves.length - 2, report: false }
          )}
        </TaskContext>
      </ClockProvider>
    </Loading>
  ));
  const position = () =>
    view
      .getByTestId('game-history-review-move')
      .getAttribute('data-shown-position') ?? '';
  const ply = () => moves.findIndex((move) => move.after === position()) + 1;
  const tick = async () => {
    clock.advance(1200);
    await settled();
  };
  return { view, actions, ply, tick, position };
}

function key(name: string, target: EventTarget = document) {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  flush();
  return event.defaultPrevented;
}

test('an unfinished replay ends at the recorded position without awarding a win', async () => {
  const { view } = replay('c4:1:001020', 6);
  try {
    await view.findByTestId('rack');
    const move = view.getByTestId('game-history-review-move');
    expect(move).toHaveTextContent('Final position');
    expect(move).not.toHaveTextContent('You won');
  } finally {
    view.unmount();
  }
});

test('the yellow diamond ends the first round and opens the second in the same replay', async () => {
  const series = 'c4:2:c72:6,0,6,1,5,2,5,3,6,0,6,1,5,2,5,3,0,6,1,6,2,5,3';
  const { view, ply } = replay(series, 8);
  try {
    await view.findByTestId('rack');
    const move = view.getByTestId('game-history-review-move');
    const side = () => move.querySelector('[role="img"]');
    const players = () => view.getByTestId('game-history-review-players');
    const wins = () =>
      Array.from(
        players().querySelectorAll('[data-component="GameSeatStat"]'),
        (score) => score.textContent?.trim()
      );
    expect(ply()).toBe(8);
    expect(wins()).toEqual(['Wins 0', 'Wins 1']);
    expect(players()).not.toHaveTextContent('Winner');
    expect(move).toHaveTextContent('Column 4');
    expect(side()).toHaveAccessibleName('Yellow diamond');
    expect(key('ArrowRight')).toBe(true);
    expect(ply()).toBe(9);
    expect(wins()).toEqual(['Wins 0', 'Wins 1']);
    expect(move).toHaveTextContent('Column 7');
    expect(side()).toHaveAccessibleName('Yellow diamond');
    expect(key('ArrowRight')).toBe(true);
    expect(ply()).toBe(10);
    expect(move).toHaveTextContent('Column 1');
    expect(side()).toHaveAccessibleName('Red circle');
    expect(key('End')).toBe(true);
    expect(wins()).toEqual(['Wins 2', 'Wins 1']);
    expect(players()).toHaveTextContent('Winner');
    expect(key('ArrowLeft')).toBe(true);
    expect(wins()).toEqual(['Wins 1', 'Wins 1']);
    expect(players()).not.toHaveTextContent('Winner');
    expect(key('Home')).toBe(true);
    expect(wins()).toEqual(['Wins 0', 'Wins 0']);
  } finally {
    view.unmount();
  }
});

test('the companion shows the defensive pop on its original board and resumes the actual game', async () => {
  const { view, actions, ply, tick, position } = replay(pop);
  try {
    await view.findByTestId('rack');
    expect(ply()).toBe(11);
    expect(key(' ')).toBe(true);
    await tick();
    expect(ply()).toBe(12);
    const better = view.getByTestId('companion-review-best');
    expect(key(' ', better)).toBe(false);
    better.click();
    await settled();
    expect(ply()).toBe(11);
    await tick();
    expect(ply()).toBe(11);
    expect(connectFourRules.legal(position())).toContain('p71:p1');
    const column = view.getByTestId('rack-column-2');
    expect(column).toHaveAccessibleName(
      /Suggested move.*Pop bottom disc from column 2/
    );
    expect(view.getByTestId('rack-column-1')).toHaveAccessibleName(
      'Column 1, 2 of 6 occupied'
    );
    column.focus();
    key('ArrowRight', column);
    expect(view.getByTestId('rack')).toHaveAttribute('data-preview-cell', '1');
    expect(view.getByTestId('rack-cell-1')).toHaveAttribute(
      'data-poppable',
      'true'
    );
    expect(view.getByTestId('rack-cell-1')).toHaveAttribute(
      'data-preview',
      'true'
    );
    expect(view.getByTestId('rack-cell-9')).toHaveAttribute(
      'data-last',
      'true'
    );
    column.click();
    expect(actions).toEqual([]);
    expect(key(' ')).toBe(true);
    await tick();
    expect(ply()).toBe(12);
    expect(column.getAttribute('aria-label')).not.toContain('Suggested');
    expect(view.getByTestId('rack')).toHaveAttribute('data-preview-cell', '-1');
    await tick();
    expect(position()).toBe(pop);
  } finally {
    view.unmount();
  }
});

test('keyboard inspection stays on the rack, while replay shortcuts step the recorded game', async () => {
  const { view, actions, ply, tick } = replay('c4:1:0010203');
  try {
    await view.findByTestId('rack');
    const board = view.getByTestId('rack');
    const first = view.getByTestId('rack-column-1');
    first.focus();
    for (const [name, n] of [
      ['ArrowRight', 2],
      ['End', 7],
      ['ArrowLeft', 6],
      ['Home', 1],
    ] as const) {
      expect(key(name, document.activeElement ?? document)).toBe(true);
      expect(
        document.activeElement === view.getByTestId('rack-column-' + n)
      ).toBe(true);
      expect(ply()).toBe(5);
    }
    key(' ', first);
    await tick();
    expect(ply()).toBe(5);
    expect(board).toHaveAttribute('data-preview-cell', '-1');
    first.blur();
    expect(key('ArrowRight')).toBe(true);
    expect(ply()).toBe(6);
    view.getByTestId('companion-review-best').click();
    await settled();
    expect(ply()).toBe(5);
    expect(board).toHaveAttribute('data-preview-cell', '3');
    expect(key('End')).toBe(true);
    expect(ply()).toBe(7);
    expect(board).toHaveAttribute('data-preview-cell', '-1');
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

function configurations(): ConnectFourConfig[] {
  const all: ConnectFourConfig[] = [];
  for (const board of ['7x6', '8x7', '9x7-5'] as const)
    for (const mode of ['classic', 'pop-out'] as const)
      for (const targetWins of [1, 2, 3] as const)
        all.push({ board, mode, targetWins });
  return all;
}

function drops(config: ConnectFourConfig, columns: number[]) {
  return encodeConnectFour(
    replaySteps(
      config,
      columns.map((column) => ({ kind: 'drop', column }))
    )
  );
}

async function analysisBoard(confirmDrop = false) {
  const Board = connectFourPresentation.AnalysisBoard;
  if (!Board) throw new Error('Missing analysis board');
  const [position, setPosition] = createSignal('c4:2:p71:0,1');
  const [suggested, suggest] = createSignal<string | null>(null);
  const [interactive, enable] = createSignal(true);
  const [revision, update] = createSignal(0);
  const actions: string[] = [];
  const view = renderOnDevice({ confirmDrop }, () => (
    <Loading fallback={null}>
      <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
        <Board
          position={position()}
          interactive={interactive()}
          suggested={suggested()}
          syncKey={revision()}
          orientation="white"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={(action) => actions.push(action)}
          testId="rack"
        />
      </TaskContext>
    </Loading>
  ));
  const rack = await view.findByTestId('rack');
  await settled();
  const tap = (id: string) => {
    view.getByTestId(id).click();
    flush();
  };
  return { view, rack, tap, setPosition, actions, suggest, enable, update };
}

test('a full rack selects the only available move type', async () => {
  const { view, rack, tap, setPosition, actions } = await analysisBoard();
  try {
    setPosition('c4:2:p71:' + [...fullRack].join(','));
    flush();
    expect(rack).toHaveAttribute('data-pop-mode', 'true');
    tap('rack-column-3');
    expect(actions).toEqual(['p71:p2']);
  } finally {
    view.unmount();
  }
});

test('a selected drop cannot count as the first tap to confirm a pop', async () => {
  const { view, tap, actions } = await analysisBoard(true);
  try {
    tap('rack-column-1');
    tap('companion-pop');
    tap('rack-column-1');
    expect(actions).toEqual([]);
    tap('rack-column-1');
    expect(actions).toEqual(['p71:p0']);
  } finally {
    view.unmount();
  }
});

test('analysis plays drops and eligible pops in each board size and series', async () => {
  const { view, tap, setPosition, actions } = await analysisBoard();
  try {
    for (const config of configurations()) {
      setPosition(drops(config, [0]));
      flush();
      expect(view.queryByTestId('companion-pop')).toBeNull();
      setPosition(drops(config, [0, 1]));
      flush();
      if (config.mode === 'classic') {
        expect(view.queryByTestId('companion-pop')).toBeNull();
        continue;
      }
      tap('companion-pop');
      tap('rack-column-2');
      expect(actions).toEqual([]);
      tap('rack-column-1');
      tap('companion-drop');
      tap('rack-column-1');
      const tag = encodeConfigTag(config);
      expect(actions.splice(0)).toEqual([tag + ':p0', tag + ':0']);
    }
  } finally {
    view.unmount();
  }
});

test('analysis resets pop selection after a lock, a move or a retry, and labels only matching hints', async () => {
  const { view, rack, tap, setPosition, suggest, enable, update } =
    await analysisBoard();
  try {
    const column = view.getByTestId('rack-column-1');
    tap('companion-pop');
    enable(false);
    flush();
    expect(view.queryByTestId('companion-pop')).toBeNull();
    enable(true);
    flush();
    expect(rack.hasAttribute('data-pop-mode')).toBe(false);
    tap('companion-pop');
    setPosition('c4:2:p71:0,1,0');
    flush();
    setPosition('c4:2:p71:0,1');
    flush();
    expect(rack.hasAttribute('data-pop-mode')).toBe(false);
    tap('companion-pop');
    update(1);
    flush();
    expect(rack.hasAttribute('data-pop-mode')).toBe(false);
    suggest('p71:p1');
    flush();
    expect(rack.hasAttribute('data-pop-mode')).toBe(false);
    suggest('p71:p0');
    flush();
    expect(column).toHaveAccessibleName(
      /Suggested move.*Pop bottom disc from column 1/
    );
    tap('companion-drop');
    expect(column.getAttribute('aria-label')).not.toContain('Suggested');
    tap('companion-pop');
    suggest('p71:0');
    flush();
    expect(column).toHaveAccessibleName(/Suggested move.*Drop in column 1/);
    tap('companion-pop');
    expect(column.getAttribute('aria-label')).not.toContain('Suggested');
  } finally {
    view.unmount();
  }
});

for (const config of configurations()) {
  test(
    encodeConfigTag(config) +
      ' recommends the same legal defense if the next turn changes',
    () => {
      const five = config.board === '9x7-5';
      const columns = five ? [0, 8, 1, 7, 2, 8, 3, 7] : [0, 6, 1, 5, 2, 6];
      const gap = five ? 4 : 3;
      const from = columns.length - 1;
      const before = drops(config, columns.slice(0, -1));
      const assess = (reply: number, quick: boolean) => {
        const game = drops(config, [...columns, reply]);
        const moves = connectFourRules.moves(game, '', []);
        return connectFourCompanion
          .review({ moves, viewer: 'black', from, quick })
          .next();
      };
      for (const quick of [false, true]) {
        const original = assess(gap, quick);
        expect(assess(gap + 1, quick)).toEqual(original);
        const action = original?.better?.action ?? '';
        expect(action).toBe(
          formatRulesAction(config, { kind: 'drop', column: gap })
        );
        expect(connectFourRules.legal(before)).toContain(action);
        const after = connectFourRules.play(before, action, '', []);
        if (!after) throw new Error('Missing defensive move');
        expect(winningSteps(decodeConnectFour(after.position))).toEqual([]);
      }
    }
  );
}

test('each Pop Out board marks only an explicit legal recommendation and clears it for play', async () => {
  const [position, setPosition] = createSignal(pop);
  const [action, suggest] = createSignal<string | null>(null);
  const [play, enable] = createSignal(false);
  const actions: string[] = [];
  const view = renderOnDevice({}, () => (
    <Loading fallback={null}>
      <ConnectFourGameBoard
        testId="rack"
        interactive={play()}
        position={position()}
        suggested={action()}
        onAction={(value) => actions.push(value)}
      />
    </Loading>
  ));
  try {
    const board = await view.findByTestId('rack');
    for (const config of configurations().filter(
      (item) => item.mode === 'pop-out'
    )) {
      const tag = encodeConfigTag(config);
      enable(false);
      setPosition(drops(config, [0, 1]));
      suggest(null);
      flush();
      expect(board).toHaveAttribute('data-preview-cell', '-1');
      suggest(tag + ':p1');
      flush();
      expect(board).toHaveAttribute('data-preview-cell', '-1');
      suggest(tag + ':p0');
      flush();
      expect(board).toHaveAttribute('data-preview-cell', '0');
      expect(view.getByTestId('rack-column-1')).toHaveAccessibleName(
        /Suggested move.*Pop bottom disc from column 1/
      );
      expect(view.getByTestId('rack-cell-0')).toHaveAttribute(
        'data-poppable',
        'true'
      );
      view.getByTestId('rack-column-1').click();
      expect(actions).toHaveLength(0);
      suggest(null);
      enable(true);
      flush();
      expect(board).toHaveAttribute('data-preview-cell', '-1');
      expect(board.hasAttribute('data-pop-mode')).toBe(false);
      expect(
        view.getByTestId('rack-column-1').getAttribute('aria-label')
      ).not.toContain('Suggested');
    }
  } finally {
    view.unmount();
  }
});

test('finished replay compares all outcomes and previews the proven win without playing it', async () => {
  const { view, actions, ply } = replay('c4:1:' + fullRack);
  try {
    await view.findByTestId('rack');
    for (let i = 0; i < 3; i++) key('ArrowLeft');
    await settled();
    expect(ply()).toBe(37);
    expect(view.getByTestId('companion-review-line')).toHaveTextContent(
      'With best play · Column 6 wins · Column 1 draws · Column 4 loses'
    );
    view.getByTestId('companion-review-best').click();
    await settled();
    expect(ply()).toBe(36);
    expect(view.getByTestId('rack-column-6')).toHaveAccessibleName(
      /Suggested move/
    );
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});
