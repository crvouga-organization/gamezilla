import { afterEach, expect, test } from 'bun:test';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PongBoardView } from '@product/pong-client/pong-board-view';
import { pongFrame } from '@product/pong-client/pong-frame';
import { pongGameClient } from '@product/pong-client/pong-game-client';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  initialPongState,
  type PongState,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderOnDevice } from './render';

const realMatchMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
});

function pointer(hover: boolean, portrait = false): void {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches:
      (hover && query.includes('hover: hover')) ||
      (portrait && query.includes('orientation: portrait')),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  });
}

const start = initialPongState(pongConfig(), () => 0);

function mount(options: {
  width?: number;
  sides?: readonly GameSide[];
  state?: PongState;
  position?: string;
  stale?: boolean;
}) {
  const inputs: unknown[] = [];
  const [sides, setSides] = createSignal<readonly GameSide[]>(
    options.sides ?? ['white']
  );
  const [position, setPosition] = createSignal(
    options.position ?? pongPositionCodec.encode(options.state ?? start)
  );
  const view = renderOnDevice(() => (
    <TaskContext
      scope="content"
      viewport={{ width: options.width ?? 390, height: 844 }}
    >
      <PongBoardView
        seats={[
          { side: 'white', name: 'avery' },
          { side: 'black', name: 'jordan_plays' },
        ]}
        position={position()}
        orientation="white"
        interactive={true}
        sound={false}
        syncKey={0}
        testId="pong"
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        onAction={() => undefined}
        simulation={{
          paused: false,
          stale: options.stale ?? false,
          sides: sides(),
          onInput: (side, input) => inputs.push([side, input]),
          onRelease: () => undefined,
        }}
      />
    </TaskContext>
  ));
  return { ...view, inputs, setPosition, setSides };
}

// regression: pong-keys-need-court-focus
test('a paddle key pressed with nothing focused moves the paddle and focuses the court', () => {
  const view = mount({});
  fireEvent.keyDown(document.body, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(view.getByRole('application'));
  expect(view.inputs).toEqual([['white', { kind: 'direction', direction: 1 }]]);
});

test('keys typed into another control stay there', () => {
  const view = mount({});
  const other = document.createElement('input');
  document.body.append(other);
  other.focus();
  fireEvent.keyDown(other, { key: 'ArrowDown' });
  expect(view.inputs).toEqual([]);
  other.remove();
});

// regression: pong-narrow-keys-undisclosed
test('a narrow screen with a mouse names the keys beside the drag', () => {
  pointer(true);
  mount({ width: 768 });
  expect(
    screen.getByText(
      /Drag up and down anywhere on the court\. W and S or the arrow keys move your paddle\./
    )
  ).toBeTruthy();
});

test('the portrait score owns space directly above the court as points change', () => {
  pointer(false, true);
  const view = mount({ width: 320 });
  const score = view.getByTestId('pong-scoreline');
  const frame = view.getByRole('application').closest('[data-board-fits]');
  expect(score.getAttribute('data-kind')).toBe('paddle-scoreline');
  expect(score.nextElementSibling).toBe(frame);
  view.setPosition(
    pongPositionCodec.encode({
      ...start,
      score: { left: 1, right: 2 },
      feedback: { ...start.feedback, points: 3 },
    })
  );
  flush();
  expect(score.textContent).toBe('1–2');
  expect(score.nextElementSibling).toBe(frame);
});

test('a touch-only phone keeps the drag guidance alone', () => {
  pointer(false);
  mount({ width: 390 });
  expect(
    screen.getByText(/Drag up and down anywhere on the court\./)
  ).toBeTruthy();
  expect(screen.queryByText(/arrow keys/)).toBeNull();
});

// regression: pong-status-omits-scorer-and-match-point
test('the serve after a point names who scored and match point', () => {
  const view = mount({
    state: {
      ...start,
      score: { left: 1, right: 2 },
      feedback: { ...start.feedback, points: 3 },
      targetScore: 3,
      servingToward: 'left',
    },
  });
  const status = view.getByRole('status');
  expect(status.textContent).toMatch(
    /^jordan_plays scored\nMatch point\nServe in \d+$/
  );
  expect(status.getAttribute('data-stage')).toBe('countdown');
  view.setSides(['black']);
  flush();
  expect(status.textContent).toStartWith('You scored');
  view.setSides(['white']);
  view.setPosition(
    pongPositionCodec.encode({
      ...start,
      score: { left: 1, right: 0 },
      feedback: { ...start.feedback, points: 1 },
      targetScore: 3,
      servingToward: 'right',
    })
  );
  flush();
  expect(view.getByRole('status').textContent).toMatch(
    /^You scored\nServe in \d+$/
  );
});

// regression: pong-finished-court-repeats-winner
test('a finished court shows the final score and carries the winner as data', () => {
  const view = mount({
    state: {
      ...start,
      phase: 'completed',
      countdown: 0,
      score: { left: 0, right: 3 },
      feedback: { ...start.feedback, points: 3 },
      targetScore: 3,
      winner: 'right',
    },
  });
  const status = view.getByRole('status');
  expect(status.textContent).toBe('Final score 0–3');
  expect(status.getAttribute('data-stage')).toBe('finished');
  expect(status.getAttribute('data-winner')).toBe('right');
});

// regression: pong-reconnecting-status-repeats-caption
test('reconnecting says so once on the court, and the caption says what it means for controls', () => {
  const view = mount({ stale: true });
  expect(view.getByRole('status').textContent).toBe('Reconnecting…');
  expect(view.getByRole('status').getAttribute('data-stage')).toBe(
    'reconnecting'
  );
  expect(
    screen.getByText(/Controls are unavailable until play resumes\./)
  ).toBeTruthy();
});

// regression: pong-two-players-sides-unnamed
test('two players on one device are not renamed on the court', () => {
  const view = mount({ sides: ['white', 'black'] });
  const scoreboard = view.getByTestId('pong-scoreboard');
  expect(scoreboard.parentElement?.getAttribute('data-board-scores')).toBe(
    'short-landscape'
  );
  expect(scoreboard.textContent).toContain('avery');
  expect(scoreboard.textContent).toContain('jordan_plays');
  expect(view.queryByText('Left player')).toBeNull();
  expect(view.queryByText('Right player')).toBeNull();
});

// regression: pong-unreadable-resign-unexplained
test('a seated player who cannot open the game is told resigning ends it', () => {
  const view = mount({ position: 'pong:broken' });
  expect(view.getByRole('alert').textContent).toContain(
    "If you're playing, resigning ends this one."
  );
});

// regression: pong-match-point-unnamed
test('match point names whose it is, or says it is yours', () => {
  const view = mount({
    state: {
      ...start,
      score: { left: 2, right: 1 },
      feedback: { ...start.feedback, points: 3 },
      targetScore: 3,
      servingToward: 'left',
    },
  });
  expect(view.getByRole('status').textContent).toMatch(
    /^jordan_plays scored\nYour match point\nServe in \d+$/
  );
  view.setPosition(
    pongPositionCodec.encode({
      ...start,
      score: { left: 1, right: 2 },
      feedback: { ...start.feedback, points: 3 },
      targetScore: 3,
      servingToward: 'right',
    })
  );
  flush();
  expect(view.getByRole('status').textContent).toMatch(
    /^You scored\nMatch point: jordan_plays\nServe in \d+$/
  );
});

// regression: pong-two-player-help-unnamed
test('two players on one phone are named in the help under the court', () => {
  pointer(false);
  mount({ sides: ['white', 'black'] });
  expect(
    screen.getByText(
      /avery: drag the left half\. jordan_plays: drag the right half\./
    )
  ).toBeTruthy();
});

// regression: pong-unreadable-resign-copy-hidden
test('anyone who cannot open the game is told what resigning does', () => {
  const view = mount({ position: 'pong:broken', sides: [] });
  expect(view.getByRole('alert').textContent).toContain(
    "If you're playing, resigning ends this one."
  );
});

test('a last return and miss update the live court with the recorded match totals', () => {
  const step = createPongStep(pongConfig());
  const context = {
    tick: 1,
    deltaMs: 1000 / 60,
    elapsedMs: 0,
    random: () => 0,
  };
  const hit = step(
    {
      ...start,
      phase: 'playing',
      targetScore: 1,
      countdown: 0,
      feedback: { ...start.feedback, serves: 1 },
      ball: { x: 85, y: 400, vx: -480, vy: 0 },
    },
    [],
    context
  );
  const view = mount({ state: hit });
  expect(view.queryByText(/Final score/)).toBeNull();
  const end = step({ ...hit, ball: { ...hit.ball, x: 1209, y: 80 } }, [], {
    ...context,
    tick: 2,
  });
  view.setPosition(pongPositionCodec.encode(end));
  flush();
  expect(view.getByRole('status').textContent).toBe(
    [
      'Final score 1–0',
      'Last rally · 1 return',
      'Total returns 1 · Best rally 1',
      'Both players · 50% saves (1/2)',
      '0% serve wins (0/1)',
      'Recover toward center after each return.',
    ].join('\n')
  );
  expect(view.getByTestId('pong-activity').textContent).toBe(
    'Peak 516 units/s'
  );
  view.setPosition(pongPositionCodec.encode(start));
  flush();
  expect(view.getByRole('status').textContent).toContain('Serve in');
  expect(view.queryByText(/Last rally/)).toBeNull();
});

const finished: PongState = {
  ...start,
  phase: 'completed',
  countdown: 0,
  targetScore: 5,
  score: { left: 4, right: 7 },
  feedback: { ...start.feedback, points: 7, paddles: 14, serves: 7 },
  variant: { scoring: 'rally', spin: false, curve: 0, rally: 4, best: 6 },
  winner: 'right',
};

const stats = {
  peak: 720,
  rally: 4,
  best: 6,
  collected: 0,
  serveWins: 3,
  freeze: 0,
  impact: 0,
  x: 0,
  y: 0,
};

test('both players’ rates count rallies once even when a serve earns bonus points', () => {
  const view = mount({ state: { ...finished, stats } });
  const status = view.getByRole('status');
  expect(status.textContent).toContain('4 returns for 3 points');
  expect(status.textContent).toContain('Both players · 67% saves (14/21)');
  expect(status.textContent).toContain('43% serve wins (3/7)');
  expect(status.textContent).toContain('Aim with the paddle edge');
  view.setPosition(pongPositionCodec.encode(finished));
  flush();
  expect(status.textContent).not.toContain('serve wins');
  expect(status.textContent).not.toContain('saves');
  expect(view.queryByText(/Peak/)).toBeNull();
});

test('rally bonus explains an overshoot and refreshes for another game with the same score', () => {
  const view = mount({ state: finished, sides: [] });
  expect(view.getByRole('status').textContent).toBe(
    'Final score 4–7\nLast rally · 4 returns for 3 points\nTotal returns 14 · Best rally 6'
  );
  view.setPosition(
    pongPositionCodec.encode({
      ...finished,
      targetScore: 6,
      feedback: { ...finished.feedback, points: 8, serves: 8 },
      variant: { scoring: 'rally', spin: false, curve: 0, rally: 2, best: 6 },
    })
  );
  flush();
  expect(view.getByRole('status').textContent).toContain(
    '2 returns for 2 points'
  );
});

test('win by two distinguishes a two-point lead at the cap from sudden death', () => {
  const deuce: PongState = {
    ...finished,
    targetScore: 2,
    variant: { scoring: 'deuce', spin: false, curve: 0, rally: 0, best: 3 },
    score: { left: 5, right: 7 },
    feedback: { ...finished.feedback, points: 12, serves: 12 },
  };
  const view = mount({ state: deuce });
  expect(view.getByRole('status').textContent).toContain('Won by 2 points');
  view.setPosition(
    pongPositionCodec.encode({
      ...deuce,
      score: { left: 6, right: 7 },
      feedback: { ...deuce.feedback, points: 13, serves: 13 },
    })
  );
  flush();
  expect(view.getByRole('status').textContent).toContain('Sudden death at 7');
});

test('the last shared life is not spoken of like several', () => {
  const serving: PongState = {
    ...start,
    targetScore: 3,
    countdown: 1,
    score: { left: 1, right: 1 },
    feedback: { ...start.feedback, points: 2, serves: 2 },
    variant: { scoring: 'survival', spin: false, curve: 0, rally: 0, best: 0 },
  };
  const view = mount({ state: serving, sides: [] });
  expect(view.getByRole('status').textContent).toBe(
    '1 shared life · Serve in 1'
  );
  const playing = createPongStep(pongConfig())(serving, [], {
    tick: 1,
    deltaMs: 1000 / 60,
    elapsedMs: 0,
    random: () => 0,
  });
  view.setPosition(pongPositionCodec.encode(playing));
  flush();
  expect(view.container.textContent).toContain('1 life · Rally 0');
});

test('shared lives end with one team recap even when one side missed every ball', () => {
  const state: PongState = {
    ...finished,
    stats,
    score: { left: 5, right: 0 },
    feedback: { ...finished.feedback, points: 5, serves: 5 },
    variant: { scoring: 'survival', spin: false, curve: 0, rally: 2, best: 6 },
    winner: null,
    servingToward: 'right',
  };
  const position = pongPositionCodec.encode(state);
  const view = mount({ sides: ['white', 'black'] });
  view.setPosition(position);
  flush();
  const status = view.getByRole('status');
  expect(status.textContent).toBe(
    'Out of shared lives. 14 returns together · Best rally 6'
  );
  expect(status.getAttribute('data-winner')).toBeNull();
  expect(view.queryByText(/First to/)).toBeNull();
  expect(view.queryByTestId('pong-scoreboard')).toBeNull();
  expect(view.queryByRole('slider')).toBeNull();
  expect(pongFrame.seats.stat(position, 'white')).toBeNull();
  expect(pongFrame.result(position, 'draw')).toEqual({
    scoreLabel: null,
    standings: [
      { side: 'white', place: 1, score: null },
      { side: 'black', place: 1, score: null },
    ],
  });
  const reason = pongGameClient.presentation.rulesDrawDescription;
  expect(reason?.(position)).toBe(status.textContent);
  expect(reason?.(pongPositionCodec.encode(start))).toBeUndefined();
});
