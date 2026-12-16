import { afterEach, expect, test } from 'bun:test';
import { PongBoard } from '@libs/pong-client-ts/pong-board';
import { pongGameClient } from '@libs/pong-client-ts/pong-game-client';
import { pongCompanion } from '@libs/pong-client-ts/pong-review';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { pongPositionCodec } from '@libs/pong-shared-ts/pong-game';
import { initialPongState } from '@libs/pong-shared-ts/pong-state';
import { freshVariant } from '@libs/pong-shared-ts/pong-variant';
import {
  type GameCuePlayOptions,
  type GameCuePort,
  GameCuePortProvider,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderOnDevice } from './render';

const config = pongConfig();

afterEach(cleanup);

function mountTracked(initial: ReturnType<typeof initialPongState>) {
  const [position, setPosition] = createSignal(
    pongPositionCodec.encode(initial)
  );
  const played: { cue: GameCue; options: GameCuePlayOptions | undefined }[] =
    [];
  const cues: GameCuePort = {
    play: (cue, options) => {
      played.push({ cue, options });
    },
    feel: () => undefined,
  };
  const view = renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 844, height: 390 }}>
      <GameCuePortProvider port={cues}>
        <PongBoard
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
            sides: ['white'],
            paused: false,
            stale: false,
            onInput: () => undefined,
            onRelease: () => undefined,
          }}
        />
      </GameCuePortProvider>
    </TaskContext>
  ));
  return { view, setPosition, played };
}

test('PongBoardView shows goalImpact at scored wall during pause', () => {
  const start = initialPongState(config, () => 0.2);
  const { view, setPosition } = mountTracked({
    ...start,
    targetScore: 2,
    phase: 'playing',
    countdown: 0,
    ball: { x: config.width - 30, y: 260, vx: 600, vy: 120 },
  });

  setPosition(
    pongPositionCodec.encode({
      ...start,
      targetScore: 2,
      phase: 'countdown',
      countdown: 60,
      score: { left: 1, right: 0 },
      feedback: { ...start.feedback, points: 1 },
      ball: { x: config.width / 2, y: config.height / 2, vx: 0, vy: 0 },
    })
  );
  flush();

  const flash = screen.getByTestId('pong-goal-flash');
  expect(flash.getAttribute('data-side')).toBe('second');
  const ball = view.getByTestId('pong-ball');
  expect(Number(ball.getAttribute('data-ball-x'))).toBe(
    config.width - config.ballRadius
  );
  expect(Number(ball.getAttribute('data-ball-y'))).toBeCloseTo(264, 0);

  setPosition(
    pongPositionCodec.encode({
      ...start,
      targetScore: 2,
      phase: 'playing',
      countdown: 0,
      score: { left: 1, right: 0 },
      feedback: { ...start.feedback, points: 1 },
      ball: { x: 40, y: 520, vx: -600, vy: 0 },
    })
  );
  flush();
  expect(screen.queryByTestId('pong-goal-flash')).toBeNull();
});

test('PongBoardView preserves final goalImpact and completed status on match point', () => {
  const start = initialPongState(config, () => 0.2);
  const { view, setPosition } = mountTracked({
    ...start,
    targetScore: 2,
    phase: 'playing',
    countdown: 0,
    score: { left: 1, right: 1 },
    feedback: { ...start.feedback, points: 2 },
    ball: { x: 40, y: 520, vx: -600, vy: 0 },
  });

  setPosition(
    pongPositionCodec.encode({
      ...start,
      targetScore: 2,
      phase: 'completed',
      countdown: 0,
      winner: 'right',
      score: { left: 1, right: 2 },
      feedback: { ...start.feedback, points: 3 },
      ball: { x: config.width / 2, y: config.height / 2, vx: 0, vy: 0 },
    })
  );
  flush();
  const endFlash = screen.getByTestId('pong-goal-flash');
  expect(endFlash.getAttribute('data-side')).toBe('first');
  expect(
    Number(view.getByTestId('pong-ball').getAttribute('data-ball-x'))
  ).toBe(config.ballRadius);
  expect(view.getByRole('status').getAttribute('data-stage')).toBe('finished');
});

test('PongScene cues pitch-shift bounce-paddle, sequence countdown ticks, and signal danger on deuce/advantage', () => {
  const start = {
    ...initialPongState(config, () => 0.2),
    targetScore: 3,
    variant: freshVariant({ spin: false, scoring: 'deuce' }),
    countdown: 180,
  };
  const { setPosition, played } = mountTracked(start);
  expect(played.map((entry) => entry.cue)).toEqual(['countdown-tick']);

  setPosition(pongPositionCodec.encode({ ...start, countdown: 120 }));
  flush();
  setPosition(pongPositionCodec.encode({ ...start, countdown: 60 }));
  flush();
  expect(played.map((entry) => entry.cue)).toEqual([
    'countdown-tick',
    'countdown-tick',
    'countdown-final',
  ]);

  played.length = 0;
  setPosition(
    pongPositionCodec.encode({
      ...start,
      phase: 'playing',
      countdown: 0,
      ball: { x: 400, y: 300, vx: -900, vy: 300 },
    })
  );
  flush();
  setPosition(
    pongPositionCodec.encode({
      ...start,
      phase: 'playing',
      countdown: 0,
      feedback: { ...start.feedback, paddles: 1 },
      ball: { x: 400, y: 300, vx: 950, vy: -300 },
    })
  );
  flush();
  const hitCue = played.find((entry) => entry.cue === 'bounce-paddle');
  expect(hitCue).toBeDefined();
  expect(hitCue?.options?.playbackRate).toBeGreaterThan(1.05);
  expect(hitCue?.options?.playbackRate).toBeLessThanOrEqual(1.35);

  played.length = 0;
  setPosition(
    pongPositionCodec.encode({
      ...start,
      phase: 'countdown',
      countdown: 60,
      score: { left: 2, right: 2 },
      feedback: { ...start.feedback, paddles: 1, points: 4 },
    })
  );
  flush();
  expect(played.some((entry) => entry.cue === 'danger')).toBe(true);
  expect(played.some((entry) => entry.cue === 'countdown-final')).toBe(false);
});

test('pongGameClient exposes lazy-loaded engine-backed pongCompanion review across points', async () => {
  const loaded = await pongGameClient.presentation.companion?.();
  expect(loaded).toBe(pongCompanion);
  const start = { ...initialPongState(config, () => 0.2), targetScore: 2 };
  const p1 = {
    ...start,
    score: { left: 1, right: 0 },
    feedback: { ...start.feedback, points: 1, paddles: 7 },
    servingToward: 'right' as const,
  };
  const p2 = {
    ...p1,
    phase: 'completed' as const,
    countdown: 0,
    score: { left: 2, right: 0 },
    winner: 'left' as const,
    feedback: { ...p1.feedback, points: 2, paddles: 9 },
  };
  const reviewer = pongCompanion.review({
    moves: [
      {
        action: pongPositionCodec.encode(p1),
        label: '1–0',
        before: pongPositionCodec.encode(start),
        after: pongPositionCodec.encode(p1),
      },
      {
        action: pongPositionCodec.encode(p2),
        label: '2–0',
        before: pongPositionCodec.encode(p1),
        after: pongPositionCodec.encode(p2),
      },
    ],
    viewer: 'white',
  });
  expect(reviewer.total).toBe(2);
  const first = reviewer.next();
  const second = reviewer.next();
  expect(first?.side).toBe('white');
  expect(first?.grade).toBe('best');
  expect(second?.grade).toBe('brilliant');
  expect(second?.firstSeatShare).toBe(1);
  expect(pongCompanion.reading('paddleMatch').message.length).toBeGreaterThan(
    0
  );
});
