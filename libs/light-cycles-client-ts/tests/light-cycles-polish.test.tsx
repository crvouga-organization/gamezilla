import { afterEach, expect, test } from 'bun:test';
import { LightCyclesBoardView } from '@libs/light-cycles-client-ts/light-cycles-board-view';
import { lightCyclesDuelClient } from '@libs/light-cycles-client-ts/light-cycles-game-client';
import { lightCyclesCompanion } from '@libs/light-cycles-client-ts/light-cycles-review';
import { lightCyclesConfig } from '@libs/light-cycles-shared-ts/light-cycles-config';
import type { LightCyclesHeading } from '@libs/light-cycles-shared-ts/light-cycles-heading';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@libs/light-cycles-shared-ts/light-cycles-position';
import { finishLightCyclesRound } from '@libs/light-cycles-shared-ts/light-cycles-round';
import type { LightCyclesState } from '@libs/light-cycles-shared-ts/light-cycles-state';
import {
  createLightCyclesInterpolation,
  createLightCyclesStep,
  lightCyclesTicksSinceMove,
} from '@libs/light-cycles-shared-ts/light-cycles-step';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type GameCuePort,
  GameCuePortProvider,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderInDevice } from './render-in-device';

const config = lightCyclesConfig();

afterEach(cleanup);

function modeFor(count: number): 2 | 3 | 4 {
  if (count === 3) return 3;
  return count === 4 ? 4 : 2;
}

function mountArena(
  initial: ReturnType<typeof lightCyclesStart>,
  inputs: unknown[] = [],
  cuesPlayed: GameCue[] = []
) {
  const codec = lightCyclesPositionCodec(modeFor(initial.seats.length));
  const [position, setPosition] = createSignal(codec.encode(initial));
  const cues: GameCuePort = {
    play: (cue) => {
      cuesPlayed.push(cue);
    },
    feel: () => undefined,
  };
  const view = renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 844, height: 390 }}>
      <GameCuePortProvider port={cues}>
        <LightCyclesBoardView
          position={position()}
          orientation="white"
          interactive={true}
          sound={false}
          syncKey={0}
          testId="arena"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={() => undefined}
          simulation={{
            paused: false,
            stale: false,
            sides: ['white'],
            onInput: (side, input) => inputs.push([side, input]),
            onRelease: () => undefined,
          }}
        />
      </GameCuePortProvider>
    </TaskContext>
  ));
  return { view, setPosition, codec };
}

const step = createLightCyclesStep(config);

function runTicks(
  start: LightCyclesState,
  count: number,
  turns: readonly {
    readonly at: number;
    readonly seat: 'white' | 'black';
    readonly heading: LightCyclesHeading;
  }[] = []
): LightCyclesState {
  let state = start;
  for (let i = 1; i <= count; i += 1) {
    const inputs = turns
      .filter((t) => t.at === i)
      .map((t, idx) => ({
        playerId: t.seat,
        sequence: idx + i,
        tick: i,
        value: { round: state.round, heading: t.heading },
      }));
    state = step(state, inputs, {
      tick: i,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: ((i - 1) * 1000) / config.tickRate,
      random: () => 0.5,
    });
  }
  return state;
}

test('TrailArena auto-zooms to overview matrix on round-over/completed and keeps final glide continuous', () => {
  const start = lightCyclesStart(2, 1);
  const running = runTicks({ ...start, phase: 'running', phaseTick: 0 }, 29, [
    { at: 10, seat: 'black', heading: 'down' },
  ]);
  const completed = runTicks(running, 1);
  expect(completed.phase).toBe('completed');
  expect(lightCyclesTicksSinceMove(completed, config.movementTicks)).toBe(0);
  const interp = createLightCyclesInterpolation(config);
  const atEnd = interp(running, completed, 1);
  expect(atEnd.glide).toBe(0);

  const { view, setPosition, codec } = mountArena(running);
  const field = view.container.querySelector('[data-follow-field]');
  expect(field?.getAttribute('style') ?? '').not.toContain(
    'matrix(1,0,0,1,0,0)'
  );
  setPosition(codec.encode(completed));
  flush();
  const afterField = view.container.querySelector('[data-follow-field]');
  expect(afterField?.getAttribute('style') ?? '').toContain(
    'matrix(1,0,0,1,0,0)'
  );
});

test('document-level keyboard steers immediately without arena focus, ignoring inputs and dialogs', () => {
  const start = {
    ...lightCyclesStart(2, 3),
    phase: 'running' as const,
    phaseTick: 3,
  };
  const inputs: unknown[] = [];
  mountArena(start, inputs);
  fireEvent.keyDown(document.body, { key: 'ArrowDown' });
  expect(inputs).toEqual([['white', { round: 1, heading: 'down' }]]);

  const input = document.createElement('input');
  document.body.append(input);
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  expect(inputs).toHaveLength(1);
  input.remove();

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  document.body.append(dialog);
  fireEvent.keyDown(document.body, { key: 'ArrowUp' });
  expect(inputs).toHaveLength(1);
  dialog.remove();
});

test('arena shows danger glow and viewer-only steer cues', () => {
  const start = {
    ...lightCyclesStart(2, 3),
    phase: 'running' as const,
    phaseTick: 0,
  };
  const nearWall = runTicks(start, 84, [
    { at: 10, seat: 'black', heading: 'up' },
    { at: 15, seat: 'black', heading: 'left' },
  ]);
  expect(nearWall.phase).toBe('running');
  const cues: GameCue[] = [];
  const { view, setPosition, codec } = mountArena(nearWall, [], cues);
  expect(
    view.getByTestId('arena-arena-rider-0').getAttribute('data-danger')
  ).toBe('true');

  const viewerTurned = runTicks(nearWall, 3, [
    { at: 1, seat: 'white', heading: 'down' },
  ]);
  setPosition(codec.encode(viewerTurned));
  flush();
  expect(cues.filter((c) => c === 'steer')).toHaveLength(1);

  cues.length = 0;
  const rivalTurned = runTicks(viewerTurned, 3, [
    { at: 1, seat: 'black', heading: 'down' },
  ]);
  setPosition(codec.encode(rivalTurned));
  flush();
  expect(cues).not.toContain('steer');
});

test('arena dims eliminated trails and distinguishes round win vs round loss cues', () => {
  const start = {
    ...lightCyclesStart(2, 3),
    phase: 'running' as const,
    phaseTick: 0,
  };
  const beforeWin = runTicks(start, 29, [
    { at: 10, seat: 'black', heading: 'down' },
  ]);
  const cues: GameCue[] = [];
  const { view, setPosition, codec } = mountArena(beforeWin, [], cues);

  const wonRound = runTicks(beforeWin, 1);
  expect(wonRound.roundWinner).toBe('white');
  setPosition(codec.encode(wonRound));
  flush();
  expect(cues).toContain('win');
  expect(
    view.getByTestId('arena-arena-trail-1').getAttribute('data-alive')
  ).toBe('false');
  expect(
    view.getByTestId('arena-arena-trail-0').getAttribute('data-alive')
  ).toBe('true');

  cues.length = 0;
  const roundTwoRunning = runTicks(
    wonRound,
    config.roundOverTicks + config.countdownTicks
  );
  setPosition(codec.encode(roundTwoRunning));
  flush();
  const r0 = present(roundTwoRunning.riders[0], 'white');
  const r1 = present(roundTwoRunning.riders[1], 'black');
  const lostRound = finishLightCyclesRound({
    ...roundTwoRunning,
    riders: [{ ...r0, alive: false }, r1],
    crashes: [{ seat: 'white', x: r0.x, y: r0.y, cause: 'wall' }],
  });
  setPosition(codec.encode(lostRound));
  flush();
  expect(cues).toContain('lose');
});

test('lightCyclesCompanion supports lazy-loading and grades multi-seat Trio/Quad milestones', async () => {
  const loaded = await lightCyclesDuelClient.presentation.companion?.();
  expect(loaded).toBe(lightCyclesCompanion);
  const quadCodec = lightCyclesPositionCodec(4);
  const s0 = {
    ...lightCyclesStart(4, 2),
    phase: 'running' as const,
    phaseTick: 9,
  };
  const red = present(
    s0.riders.find((r) => r.seat === 'red'),
    'red'
  );
  const redCrash = {
    ...s0,
    riders: s0.riders.map((r) =>
      r.seat === 'red' ? { ...r, alive: false } : r
    ),
    crashes: [
      {
        seat: 'red' as const,
        x: red.x,
        y: red.y,
        cause: 'wall' as const,
      },
    ],
  };
  const reviewer = lightCyclesCompanion.review({
    moves: [
      {
        action: quadCodec.encode(redCrash),
        label: 'R1 · Nova out',
        before: quadCodec.encode(s0),
        after: quadCodec.encode(redCrash),
      },
    ],
    viewer: 'white',
  });
  expect(reviewer.total).toBe(1);
  const verdict = reviewer.next();
  expect(verdict?.side).toBe('red');
  expect(verdict?.grade).toBe('blunder');
  expect(verdict?.firstSeatShare).toBeGreaterThan(0);
  expect(verdict?.firstSeatShare).toBeLessThan(1);
  expect(
    lightCyclesCompanion.reading('cycleClash').message.length
  ).toBeGreaterThan(0);
});
