import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PongBoard } from '@product/pong-client/pong-board';
import { pongFrame } from '@product/pong-client/pong-frame';
import { pongLesson } from '@product/pong-client/pong-lesson';
import { pongStatus } from '@product/pong-client/pong-status';
import {
  pongGameShared,
  pongPositionCodec,
} from '@product/pong-shared/pong-game';
import { cleanup } from '@solidjs/testing-library';
import { renderOnDevice } from './render';

afterEach(cleanup);

test('host option encodings compose and survive restart', () => {
  const rules = pongGameShared.registration.rules;
  const setup = rules.configuration;
  if (!setup) throw new Error('Missing setup');
  const selected: Readonly<Record<string, string>> = {
    arena: 'bumpers',
    returns: 'hyper',
    scoring: 'rally',
    pace: 'turbo',
    paddle: 'large',
    powers: 'mayhem',
    acceleration: 'flat',
  };
  let position = rules.initial();
  for (const option of pongFrame.options) {
    const choice =
      option.kind === 'count'
        ? option.encode(12)
        : option.encode(selected[option.id] ?? option.default);
    const next = setup.apply(position, choice);
    if (!next) throw new Error(choice);
    position = next;
  }
  const saved = setup.restart(position);
  expect(pongFrame.options.map((group) => group.read(saved))).toEqual([
    12,
    'bumpers',
    'hyper',
    'rally',
    'turbo',
    'large',
    'mayhem',
    'flat',
    'auto',
  ]);
  const state = pongPositionCodec.decode(saved);
  if (!state) throw new Error('Invalid position');
  expect(pongStatus(state, undefined)).toContain('4 returns');
});

function courtAt(position: string) {
  return renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 960, height: 700 }}>
      <PongBoard
        position={position}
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
          stale: false,
          sides: ['white'],
          onInput: () => undefined,
          onRelease: () => undefined,
        }}
      />
    </TaskContext>
  ));
}

test('obstacles that let the ball through are drawn faintly', () => {
  const rules = pongGameShared.registration.rules;
  const chosen = rules.configuration?.apply(rules.initial(), 'arena=portals');
  const state = chosen ? pongPositionCodec.decode(chosen) : null;
  if (!state?.variant) throw new Error('Missing portals');
  const { variant } = state;
  const restingAfter = (obstacles: number) => {
    const position = { ...state, variant: { ...variant, obstacles } };
    const view = courtAt(pongPositionCodec.encode(position));
    const portal = view.getByTestId('pong-portal-0');
    const resting = portal.closest('[data-resting]') !== null;
    cleanup();
    return resting;
  };
  expect([restingAfter(4), restingAfter(5)]).toEqual([false, true]);
});

test('arena variants render bumpers, portals, barriers, and vortex on the court', () => {
  const rules = pongGameShared.registration.rules;
  const setup = rules.configuration;
  if (!setup) throw new Error('Missing setup');
  const cases = [
    ['arena=bumpers', 'pong-bumper-0'],
    ['arena=portals', 'pong-portal-0'],
    ['arena=barriers', 'pong-barrier-0'],
    ['arena=vortex', 'pong-vortex'],
  ] as const;
  for (const [choice, testId] of cases) {
    const position = setup.apply(rules.initial(), choice);
    if (!position) throw new Error(choice);
    const view = courtAt(position);
    expect(view.getByTestId(testId)).toBeDefined();
    cleanup();
  }
});

test('the spin lesson requires a moving upward return and shows the curved flight', () => {
  const drill = pongLesson.find((one) => one.id === 'bend-a-return');
  if (!drill) throw new Error('Missing spin lesson');
  const play = (target: number) =>
    drill.play(drill.initial(), JSON.stringify({ kind: 'target', target }), 0);
  expect(play(0.42)).toBeNull();
  const returned = pongPositionCodec.decode(play(0.1) ?? '');
  expect(returned?.variant?.curve).toBe(-1);
  expect(returned?.ball.vy).toBeLessThan(0);
  expect(returned?.ball.y).toBeLessThan(300);
});
