import { afterEach, expect, test } from 'bun:test';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LightCyclesBoardView } from '@product/light-cycles-client/light-cycles-board-view';
import { lightCyclesFrame } from '@product/light-cycles-client/light-cycles-frame';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';

import { cleanup } from '@solidjs/testing-library';
import { createRoot } from 'solid-js';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

const trio = lightCyclesPositionCodec(3);

function running(state: LightCyclesState): LightCyclesState {
  return { ...state, phase: 'running', phaseTick: 1 };
}

function otherDeviceSimulation(onClaim: () => void): GameSimulationControls {
  return {
    paused: false,
    stale: false,
    sides: [],
    elsewhere: ['white' as const],
    claim: onClaim,
    onInput: () => {
      throw new Error('a device that does not steer sends no turn');
    },
    onRelease: () => {},
  };
}

function renderOtherDeviceArena(
  position: string,
  simulation: GameSimulationControls
) {
  return renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <LightCyclesBoardView
        position={position}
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
        simulation={simulation}
      />
    </TaskContext>
  ));
}

function rideFromThisDevice(
  position: string,
  simulation: GameSimulationControls
) {
  return createRoot((dispose) => {
    const session = lightCyclesFrame(3).createBoard({
      position,
      orientation: 'white',
      interactive: true,
      sound: false,
      syncKey: 0,
      testId: 'arena',
      setup: null,
      hand: null,
      committed: [],
      commitment: null,
      onAction: () => {},
      simulation,
      viewer: 'white',
      seats: [],
    });
    const [ride] = session.actions();
    ride?.run();
    const line = session.line?.();
    dispose();
    return { ride, line };
  });
}

test("a person's other device says it does not steer their rider and offers to ride from it", () => {
  let claims = 0;
  const simulation = otherDeviceSimulation(() => {
    claims += 1;
  });
  const position = trio.encode(running(lightCyclesStart(3, 3)));
  const view = renderOtherDeviceArena(position, simulation);
  expect(view.getByTestId('arena-status').dataset['steering']).toBe(
    'elsewhere'
  );
  expect(view.queryByTestId('arena-white-pad-up')).toBeNull();
  const { ride, line } = rideFromThisDevice(position, simulation);
  expect(ride?.id).toBe('ride-here');
  expect(ride?.intent).toBe('take-control');
  expect(ride?.label).toBe('Ride from this device');
  expect(claims).toBe(1);
  expect(line).toBe('Round 1 · You ride Comet on another device.');
});
