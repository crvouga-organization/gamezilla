import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LightCyclesBoardView } from '@product/light-cycles-client/light-cycles-board-view';
import { lightCyclesCompanionTip } from '@product/light-cycles-client/light-cycles-companion';
import { lightCyclesFrame } from '@product/light-cycles-client/light-cycles-frame';
import { initialDrive } from '@product/light-cycles-shared/light-cycles-arcade';
import {
  type LightCyclesRiderCount,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import { retireLightCyclesRider } from '@product/light-cycles-shared/light-cycles-round';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

const trio = lightCyclesPositionCodec(3);

function renderArena(
  initial: LightCyclesState,
  count: LightCyclesRiderCount = 3
) {
  const codec = lightCyclesPositionCodec(count);
  const [position, setPosition] = createSignal(codec.encode(initial));
  const [stale, setStale] = createSignal(false);
  const view = renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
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
        onAction={() => {}}
        simulation={{
          paused: false,
          stale: stale(),
          sides: ['white'],
          onInput: () => {},
          onRelease: () => {},
        }}
      />
    </TaskContext>
  ));
  return {
    ...view,
    setStale,
    set: (next: LightCyclesState) => {
      setPosition(codec.encode(next));
      flush();
    },
  };
}

test('Warp Portals and Torus render markers and describe their rules', () => {
  const portalsState: LightCyclesState = {
    ...lightCyclesStart(3, 3),
    arena: 'portals',
    torus: true,
  };
  const view = renderArena(portalsState);
  expect(view.container.querySelectorAll('[data-portal]')).toHaveLength(4);
  expect(view.container.querySelectorAll('[data-torus]')).toHaveLength(1);
  expect(view.getByTestId('arena-description').textContent).toContain(
    'warp portals A and B'
  );
  expect(view.getByTestId('arena-description').textContent).toContain(
    'Every edge wraps'
  );
  expect(
    lightCyclesCompanionTip(trio.encode(portalsState), 'white')?.message
  ).toContain('warp portal A or B');

  const frame = lightCyclesFrame(3);
  expect(
    frame.options.map((option) => option.read(trio.encode(portalsState)))
  ).toEqual([
    3,
    'standard',
    'portals',
    'torus',
    'classic',
    'infinite',
    'standard-size',
    'powers-off',
  ]);
});
test('Speedway, Storm Zone and Labyrinth show hazards and describe rules', () => {
  const speedwayState: LightCyclesState = {
    ...lightCyclesStart(3, 3),
    arena: 'speedway',
    phase: 'running',
    phaseTick: 1,
  };
  const view = renderArena(speedwayState);
  expect(view.container.querySelectorAll('[data-speed-pad]')).toHaveLength(6);
  expect(
    lightCyclesCompanionTip(trio.encode(speedwayState), 'white')?.message
  ).toContain('boost strip');

  const stormState: LightCyclesState = {
    ...lightCyclesStart(3, 3),
    arena: 'storm',
    phase: 'running',
    phaseTick: 60,
    storm: 1,
  };
  view.set(stormState);
  expect(view.container.querySelector('[data-storm-inset="1"]')).not.toBeNull();
  expect(view.getByTestId('arena-description').textContent).toContain(
    'Storm perimeter has closed 1 ring inward'
  );
  expect(
    lightCyclesCompanionTip(trio.encode(stormState), 'white')?.message
  ).toContain('storm walls');

  const labyrinthState: LightCyclesState = {
    ...lightCyclesStart(3, 3),
    arena: 'labyrinth',
  };
  view.set(labyrinthState);
  expect(
    view.container.querySelectorAll('[data-barrier]').length
  ).toBeGreaterThan(8);
});

test('arcade controls and pickups appear only for an enabled match', () => {
  const start: LightCyclesState = {
    ...lightCyclesStart(3, 3),
    phase: 'running',
  };
  const view = renderArena(start);
  expect(view.queryByRole('button', { name: 'Boost' })).toBeNull();
  view.set({ ...start, powers: 'standard' });
  expect(view.getByRole('button', { name: 'Boost' })).toBeDefined();
  expect(view.getByRole('button', { name: 'Brake' })).toBeDefined();
  expect(view.container.querySelectorAll('[data-pickup]')).toHaveLength(6);
});

test('round replay seeks locally and clears when play resumes', () => {
  const start = { ...lightCyclesStart(3, 3), phase: 'running' as const };
  const view = renderArena(start);
  const position = () => view.getByTestId('arena-arena-rider-0').dataset['x'];
  const first = position();
  view.set(finishRound(start));
  expect(view.queryByTestId('arena-review')).toBeNull();
  const last = position();
  expect(last).not.toBe(first);
  const slider = view.getByRole('slider', { name: 'Round replay' });
  fireEvent.input(slider, { target: { value: '0' } });
  flush();
  expect(position()).toBe(first);
  expect(view.getByTestId('arena-status').dataset['steering']).toBe(
    'round-over'
  );
  fireEvent.input(slider, { target: { value: '1' } });
  flush();
  expect(position()).toBe(last);
  view.set(lightCyclesStart(3, 3));
  expect(view.queryByRole('slider', { name: 'Round replay' })).toBeNull();
});

test('one win, one cutoff and one pickup are not spoken of like several', () => {
  const start: LightCyclesState = {
    ...lightCyclesStart(3, 1),
    overtime: true,
    powers: 'standard',
  };
  const frame = lightCyclesFrame(3);
  expect(frame.target?.(trio.encode(start))).toBe('1 win · lead by two');
  const over = finishRound(start);
  const position = trio.encode({
    ...over,
    riders: over.riders.map((rider) => ({
      ...rider,
      drive: { ...initialDrive, used: 1, cutoffs: 1 },
    })),
  });
  const facts = frame.seats.facts(position, 'white', []);
  expect(facts).toContain('1 cutoff');
  expect(facts).toContain('1 pickup');
});

function finishRound(start: LightCyclesState) {
  const config = lightCyclesConfig();
  const step = createLightCyclesStep(config);
  let state: LightCyclesState = { ...start, phase: 'running' };
  for (let tick = 1; tick <= 150 && state.phase === 'running'; tick++)
    state = step(state, [], {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: (tick * 1000) / config.tickRate,
      random: () => 0,
    });
  return state;
}

test('Duel reopens a drawn final round and explains why the leader still won', () => {
  const start = lightCyclesStart(2, 9);
  const final = finishRound({
    ...start,
    round: start.maxRounds,
    scores: [7, 6],
  });
  const view = renderArena(final, 2);
  const review = view.getByTestId('arena-review');
  expect(view.queryByRole('slider')).toBeNull();
  expect(view.getByRole('heading', { name: 'Round 15 review' })).toBeTruthy();
  expect(review.textContent).toContain(
    'After 15 rounds, Comet had the most round wins.'
  );
  expect(review.textContent).toContain('Comet · 7 wins');
  expect(review.textContent).toContain('Ember · 6 wins');
  expect(review.textContent).toContain('2 drawn rounds');
  expect(review.textContent).toContain('No rider survived. Nobody scored.');
  expect(review.textContent).toContain('Comet hit a wall.');
  expect(review.textContent).toContain('Last cell at column 40, row 7.');
  expect(
    review.closest(
      '[aria-live], [role="status"], [data-component="VisuallyHidden"]'
    )
  ).toBeNull();
});

test('Trio keeps the win-by-two decision and trail collisions visible while scrubbing', () => {
  const start: LightCyclesState = {
    ...lightCyclesStart(3, 2),
    round: 4,
    roundWinner: 'black',
    scores: [1, 2, 0],
    overtime: true,
    phase: 'running',
  };
  const view = renderArena(start);
  expect(view.queryByTestId('arena-review')).toBeNull();
  view.set(finishRound(start));
  const review = view.getByTestId('arena-review');
  expect(review.textContent).toContain(
    'Ember won by meeting the target of 2 and leading every rival by at least two.'
  );
  expect(review.textContent).toContain(
    'Ember was the last rider. Round wins increased from 2 to 3.'
  );
  expect(review.textContent).toContain('Nova hit a trail.');
  expect(review.textContent).toContain('Comet hit a trail.');
  expect(view.getByTestId('arena-description').textContent).toContain(
    'Nova hit a trail.'
  );
  const result = review.textContent;
  fireEvent.input(view.getByRole('slider'), { target: { value: '0' } });
  flush();
  expect(view.getByTestId('arena-description').textContent).not.toContain(
    'Nova hit a trail.'
  );
  expect(review.textContent).toBe(result);
  view.set(lightCyclesStart(3, 2));
  expect(view.queryByTestId('arena-review')).toBeNull();
});

test('Quad separates a contested cell and a retirement from the riders sharing the match lead', () => {
  const start = lightCyclesStart(4, 9);
  const riders = start.riders.map((rider) =>
    rider.seat === 'black' ? { ...rider, x: 11, y: 6 } : rider
  );
  const cells = start.trails.split('');
  cells[6 * start.width + 11] = '1';
  const state = retireLightCyclesRider(
    {
      ...start,
      riders,
      trails: cells.join(''),
      phase: 'running',
      round: start.maxRounds,
      scores: [5, 2, 4, 1],
    },
    'blue'
  );
  const view = renderArena(finishRound(state), 4);
  const review = view.getByTestId('arena-review');
  expect(review.textContent).toContain('Comet and Nova tied for the lead.');
  expect(review.textContent).toContain(
    'Nova was the last rider. Round wins increased from 4 to 5.'
  );
  expect(review.textContent).toContain(
    'Comet tried to enter the same cell as another rider.'
  );
  expect(review.textContent).toContain(
    'Ember tried to enter the same cell as another rider.'
  );
  expect(review.textContent).toContain('Volt retired.');
  expect(review.textContent).toContain('Volt · 1 win');
  expect(view.getByTestId('arena-description').textContent).toContain(
    'Volt retired at column 10, row 22.'
  );
});

test('a stale finish waits for the arena to sync before showing final scoring', () => {
  const view = renderArena(finishRound(lightCyclesStart(3, 1)));
  view.setStale(true);
  flush();
  expect(view.queryByTestId('arena-review')).toBeNull();
  view.setStale(false);
  flush();
  expect(view.getByRole('heading', { name: 'Final scoring' })).toBeTruthy();
  expect(view.queryByRole('button', { name: /Steer/ })).toBeNull();
  expect(view.getByTestId('arena-review').textContent).toContain(
    'Ember won by reaching the target of 1.'
  );
});
