import { afterEach, expect, test } from 'bun:test';
import { LightCyclesBoardView } from '@libs/light-cycles-client-ts/light-cycles-board-view';
import { lightCyclesCompanionTip } from '@libs/light-cycles-client-ts/light-cycles-companion';
import { lightCyclesFrame } from '@libs/light-cycles-client-ts/light-cycles-frame';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@libs/light-cycles-shared-ts/light-cycles-position';
import type { LightCyclesState } from '@libs/light-cycles-shared-ts/light-cycles-state';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

const trio = lightCyclesPositionCodec(3);

function renderArena(initial: LightCyclesState) {
  const [position, setPosition] = createSignal(trio.encode(initial));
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
          stale: false,
          sides: ['white'],
          onInput: () => {},
          onRelease: () => {},
        }}
      />
    </TaskContext>
  ));
  return {
    ...view,
    set: (next: LightCyclesState) => {
      setPosition(trio.encode(next));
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
    'Storm perimeter has closed 1 rings inward'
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
