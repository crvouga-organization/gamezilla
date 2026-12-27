import { expect, test } from 'bun:test';
import {
  initialDrive,
  pickups,
} from '@product/light-cycles-shared/light-cycles-arcade';
import { lightCyclesBotInput } from '@product/light-cycles-shared/light-cycles-bot';
import { lightCyclesConfig } from '@product/light-cycles-shared/light-cycles-config';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';

const step = createLightCyclesStep(lightCyclesConfig());
const codec = lightCyclesPositionCodec(4);
const start: LightCyclesState = {
  ...lightCyclesStart(4, 3),
  phase: 'running',
  powers: 'standard',
  phaseTick: 2,
};
const ctx = { tick: 3, elapsedMs: 100, deltaMs: 1000 / 30, random: () => 0 };
test('arcade pickups and active effects survive a snapshot on every tick', () => {
  let state = start;
  expect(pickups(start)).toHaveLength(6);
  for (let i = 0; i < 19; i++) {
    state = step(state, [], ctx);
    expect(codec.decode(codec.encode(state))).toEqual(state);
  }
  expect(state.riders.map((r) => r.drive?.power)).toEqual([
    'phase',
    'cut',
    'shield',
    'ghost',
  ]);
  expect(state.trails[15 * 40 + 9]).toBe('.');
});
test('boost and brake each spend energy once and respect the active round', () => {
  for (const drive of ['boost', 'brake'] as const) {
    const input = {
      playerId: 'white',
      sequence: 1,
      tick: 3,
      value: { round: 1, heading: 'right' as const, drive },
    };
    const state = step(start, [input, input], ctx);
    expect(state.riders[0]?.x).toBe(drive === 'boost' ? 11 : 9);
    expect(state.riders[0]?.drive?.energy).toBe(drive === 'boost' ? 6 : 7);
    expect(codec.decode(codec.encode(state))).toEqual(state);
  }
});
test('a drive input is a drive-only command: it sets the drive and does not queue a turn', () => {
  const counting = { ...start, phase: 'countdown' as const, phaseTick: 0 };
  const state = step(
    counting,
    [
      {
        playerId: 'white',
        sequence: 1,
        tick: 1,
        value: { round: 1, heading: 'down' as const, drive: 'boost' as const },
      },
    ],
    { tick: 1, elapsedMs: 0, deltaMs: 1000 / 30, random: () => 0 }
  );
  expect(state.riders[0]?.turns).toEqual([]);
  expect(state.riders[0]?.drive?.command).toBe('boost');
});

test('phase jumps, shield absorbs and cut clears enemy trails', () => {
  for (const power of ['phase', 'shield', 'cut'] as const) {
    const state = {
      ...start,
      trails: start.trails.slice(0, 250) + '1' + start.trails.slice(251),
      riders: start.riders.map((r) => ({
        ...r,
        drive: { ...initialDrive, power },
      })),
    };
    const moved = step(state, [], ctx);
    expect(moved.riders[0]?.alive).toBe(true);
    expect(moved.riders[0]?.x).toBe(power === 'phase' ? 11 : 9);
    expect(moved.trails[250]).toBe(power === 'cut' ? '.' : '1');
    expect(moved.riders[0]?.drive?.power).toBe('none');
    expect(codec.decode(codec.encode(moved))).toEqual(moved);
  }
});

test('Overdrive rotates the pickups twice as often and EMP affects opponents only', () => {
  const state = { ...start, phaseTick: 92, powers: 'overdrive' as const };
  expect(pickups(state)[0]?.power).toBe('cut');
  expect(pickups({ ...state, powers: 'standard' })[0]?.power).toBe('phase');
  let next: LightCyclesState = state;
  for (let i = 0; i < 13; i++) next = step(next, [], ctx);
  expect(next.riders[3]?.drive?.slow).toBe(0);
  expect(next.riders[0]?.drive?.slow).toBeGreaterThan(0);
  expect(codec.decode(codec.encode(next))).toEqual(next);
});

test('non-canonical energy and timed effects are refused', () => {
  const encoded = codec.encode(step(start, [], ctx));
  expect(
    codec.decode(encoded.replace('"energy":10', '"energy":99'))
  ).toBeNull();
  expect(
    codec.decode(encoded.replace('"duration":0', '"duration":9'))
  ).toBeNull();
});

test('hard riders spend energy for a clear pickup approach with room to exit', () => {
  const bot = lightCyclesBotInput(lightCyclesConfig());
  let state = start;
  for (let tick = 0; tick < 9; tick++) state = step(state, [], ctx);
  expect(bot(state, 'white', 'hard', ctx).drive).toBe('boost');
  const blocked = {
    ...state,
    trails: state.trails.slice(0, 255) + '1' + state.trails.slice(256),
  };
  expect(bot(blocked, 'white', 'hard', ctx).drive).toBeUndefined();
  expect(bot(state, 'white', 'easy', ctx).drive).toBeUndefined();
});
