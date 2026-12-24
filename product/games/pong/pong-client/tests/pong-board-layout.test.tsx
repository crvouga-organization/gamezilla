import { afterEach, expect, test } from 'bun:test';
import { PongBoardView } from '@product/pong-client/pong-board-view';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { initialPongState } from '@product/pong-shared/pong-state';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup, screen } from '@solidjs/testing-library';
import { renderOnDevice } from './render';

afterEach(cleanup);

function mount(width: number): void {
  renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width, height: 900 }}>
      <PongBoardView
        seats={[
          { side: 'white', name: 'avery' },
          { side: 'black', name: 'jordan_plays' },
        ]}
        position={pongPositionCodec.encode(
          initialPongState(pongConfig(), () => 0)
        )}
        orientation="white"
        interactive={false}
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
          stale: false,
          sides: ['white'],
          onInput: () => undefined,
          onRelease: () => undefined,
        }}
      />
    </TaskContext>
  ));
}

// regression: pong-court-chrome-repeated
// regression: pong-keyboard-entry-undisclosed
// regression: pong-wide-guidance-asks-for-focus
test('wide: discover court focus, keys and dragging beside the points that win', () => {
  mount(1440);
  expect(screen.queryByTestId('pong-white-control')).toBeNull();
  expect(screen.getByTestId('pong-target').textContent).toBe('First to 11');
  expect(
    screen.getByText(/W and S or the arrow keys move your paddle/)
  ).toBeTruthy();
  expect(screen.queryByText(/Click or Tab/)).toBeNull();
  expect(screen.getByText(/You can also drag up and down/)).toBeTruthy();
});

// regression: pong-slider-sideways
// regression: pong-lane-beside-court
test("phone: the paddle's upright slider lies over its own half of the court", () => {
  mount(390);
  const slider = screen.getByTestId('pong-white-control');
  expect(slider.getAttribute('aria-orientation')).toBe('vertical');
  expect(slider.getAttribute('data-overlay')).toBe('true');
  const half = slider.parentElement;
  expect(half?.getAttribute('data-side')).toBe('first');
  const court = screen.getByTestId('pong');
  expect(half?.parentElement).toBe(court.parentElement);
  expect(screen.queryByTestId('pong-black-control')).toBeNull();
  expect(
    screen.getByText(/Drag up and down anywhere on the court/)
  ).toBeTruthy();
});

// regression: pong-markers-unmatched
// regression: pong-other-half-unnamed
test("each paddle takes its seat's color, and the court names players only where the seats step out", () => {
  mount(390);
  expect(
    screen.getByTestId('pong-first-paddle').getAttribute('data-color')
  ).toBe('player1');
  expect(
    screen.getByTestId('pong-second-paddle').getAttribute('data-color')
  ).toBe('player2');
  expectShortLandscapeOnly(screen.getByTestId('pong-scoreboard'));
});

test('scores have spoken labels and the serve is visible on the court', () => {
  mount(1440);
  for (const id of ['pong-score-left', 'pong-score-right'])
    expect(
      screen.getByTestId(id).closest('[data-component="VisuallyHidden"]')
    ).not.toBeNull();
  expect(
    screen.getByTestId('pong').contains(screen.getByTestId('pong-status'))
  ).toBe(true);
});

// regression: pong-score-off-court
// regression: pong-score-over-ball-path
test('the court draws no score over the play; a listener hears it', () => {
  mount(1440);
  const scoreboard = screen.getByTestId('pong-scoreboard');
  expectShortLandscapeOnly(scoreboard);
  expect(screen.getByTestId('pong').contains(scoreboard)).toBe(false);
  expect(scoreboard.getAttribute('aria-hidden')).toBe('true');
  expect(screen.getByTestId('pong-score-left').textContent).toBe('Left 0');
});

function expectShortLandscapeOnly(scoreboard: HTMLElement): void {
  expect(scoreboard.parentElement?.getAttribute('data-board-scores')).toBe(
    'short-landscape'
  );
}

// regression: pong-phone-court-small
// regression: pong-phone-court-small-again
test('phone: the court takes the whole width, its paddles and score readable', () => {
  mount(390);
  const stage = screen.getByTestId('pong').parentElement;
  expect(stage?.children).toHaveLength(2);
  expect(stage?.querySelectorAll('input[type="range"]')).toHaveLength(1);
  expect(
    stage?.parentElement?.querySelectorAll('input[type="range"]')
  ).toHaveLength(1);
  const paddle = screen.getByTestId('pong-first-paddle');
  expect(Number(paddle.getAttribute('width'))).toBe(
    pongConfig().paddleWidth * 2
  );
});

// regression: pong-score-muted-on-court
test('each score has its side name beside it', () => {
  mount(390);
  const first = screen.getByTestId('pong-court-score-first');
  const mark = screen
    .getByTestId('pong-scoreboard')
    .querySelector('[data-side="first"][data-own]');
  if (mark === null) throw new Error('no side name');
  expect(mark.parentElement).toBe(first.parentElement);
});

// regression: pong-thumb-over-play
// regression: pong-drag-lane-narrow
test('phone: a thumb-wide drag lane runs along the outer edge of the person’s own half', () => {
  mount(390);
  const config = pongConfig();
  const lane = screen.getByTestId('pong-first-lane');
  expect(Number(lane.getAttribute('x'))).toBe(0);
  const width = Number(lane.getAttribute('width'));
  expect(width).toBeGreaterThan(config.paddleInset);
  expect(width).toBeGreaterThanOrEqual(config.width / 6);
  expect(width).toBeLessThan(config.width / 4);
  expect(screen.queryByTestId('pong-second-lane')).toBeNull();
});

// regression: pong-slider-stray
test('the paddle control names its side', () => {
  mount(390);
  const control = screen.getByTestId('pong-white-control');
  expect(control.getAttribute('data-paddle')).toBe('player1');
  expect(control.getAttribute('aria-label')).toBe('Left paddle');
});

// regression: pong-ball-tiny
test('the ball is drawn round, larger than it plays, centred where it plays', () => {
  mount(390);
  const config = pongConfig();
  const ball = screen.getByTestId('pong-ball');
  expect(ball.tagName.toLowerCase()).toBe('circle');
  expect(Number(ball.getAttribute('r'))).toBe(config.ballRadius * 2.4);
  expect(Number(ball.getAttribute('cx'))).toBe(config.width / 2);
});
