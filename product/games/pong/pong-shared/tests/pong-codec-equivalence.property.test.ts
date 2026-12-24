import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  type Arcade,
  arcadeSchema,
  freshArcade,
  statsSchema,
} from '@product/pong-shared/pong-arcade';
import { pongCodec } from '@product/pong-shared/pong-codec';
import { pongConfig } from '@product/pong-shared/pong-config';
import {
  type PongState,
  parsePongInput,
} from '@product/pong-shared/pong-state';
import fc from 'fast-check';
import { referencePongCodec, referencePongInput } from './pong-codec-reference';
import { pongSimulation } from './pong-fixture';

const config = pongConfig({ targetScore: 3 });
const codec = pongCodec(config);
const reference = referencePongCodec(config);

function playedStates(): PongState[] {
  const simulation = pongSimulation('equivalence', config);
  const states: PongState[] = [simulation.current()];
  for (let tick = 1; tick <= 600; tick++) {
    simulation.enqueue({
      playerId: tick % 2 === 0 ? 'left' : 'right',
      sequence: tick,
      tick: tick + 1,
      value: { kind: 'target', target: (tick % 7) / 6 },
    });
    simulation.advanceTicks(1);
    if (tick % 15 === 0) states.push(simulation.current());
  }
  return states;
}

const PATHS = [
  [],
  ['targetScore'],
  ['phase'],
  ['countdown'],
  ['servingToward'],
  ['paddles'],
  ['paddles', 'left'],
  ['paddles', 'left', 'y'],
  ['paddles', 'right', 'input'],
  ['paddles', 'right', 'input', 'target'],
  ['paddles', 'left', 'input', 'direction'],
  ['paddles', 'left', 'inputTick'],
  ['ball'],
  ['ball', 'x'],
  ['ball', 'y'],
  ['ball', 'vx'],
  ['ball', 'vy'],
  ['score', 'left'],
  ['score', 'right'],
  ['winner'],
  ['feedback', 'points'],
  ['feedback', 'serves'],
  ['feedback', 'walls'],
] as const;

const extra = Symbol('extra key');
const CONSTANTS: readonly unknown[] = [
  extra,
  undefined,
  null,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  -1,
  0,
  0.5,
  1,
  2,
  3,
  99,
  100,
  180,
  181,
  1.5,
  2 ** 53,
  'left',
  'right',
  'playing',
  'countdown',
  'completed',
  'direction',
  'target',
  [],
  {},
  { kind: 'direction', direction: 1 },
  { kind: 'target', target: 1.2 },
  { kind: 'target', target: 1.0000001 },
  -0.0000001,
  1.0000001,
  9.9,
  10,
  71.9,
  72,
  728,
  728.1,
  -10,
  -10.1,
  790,
  790.1,
  1210,
  1210.1,
  179,
];
const odd = fc.oneof(
  fc.constantFrom(...CONSTANTS),
  fc.double({ min: -50, max: 1300, noNaN: true }),
  fc.integer({ min: -5, max: 200 })
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mutate(state: PongState, path: readonly string[], value: unknown) {
  const copy: Record<string, unknown> = structuredClone(state);
  if (path.length === 0) return value === extra ? { ...copy, extra: 1 } : copy;
  let parent = copy;
  for (const key of path.slice(0, -1)) {
    const next = parent[key];
    if (!isRecord(next)) return copy;
    parent = next;
  }
  const last = path[path.length - 1] ?? '';
  const current = parent[last];
  if (value === extra && isRecord(current))
    parent[last] = { ...current, extra: 1 };
  else parent[last] = value;
  return copy;
}

function expectSameCodec(candidate: unknown): void {
  const json = outcome(() => JSON.stringify(candidate));
  const decoded = codec.decode(json);
  expect(decoded).toEqual(reference.decode(json));
  if (decoded !== null)
    expect(codec.encode(decoded)).toBe(reference.encode(decoded));
}

function outcome(run: () => string): string {
  try {
    return run();
  } catch {
    return 'refused';
  }
}

const states = playedStates();

test('hand-written Pong state checks accept and encode exactly what the schema did', () => {
  expect(new Set(states.map((state) => state.phase)).size).toBe(3);
  assertProperty(
    'Pong codec matches its schema reference',
    fc.property(
      fc.constantFrom(...states),
      fc.constantFrom(...PATHS),
      odd,
      (state, path, value) => expectSameCodec(mutate(state, path, value))
    ),
    { numRuns: 4000 }
  );
});

for (const path of PATHS) {
  const field = path.join('.') || 'root';
  test(`every boundary edit of every played state matches the schema at ${field}`, () => {
    for (const state of states)
      for (const value of CONSTANTS)
        expectSameCodec(mutate(state, path, value));
  });
}

test('hand-written Pong input checks accept exactly what the schema did', () => {
  assertProperty(
    'Pong input matches its schema reference',
    fc.property(
      fc.record(
        { kind: fc.constantFrom<unknown>('direction', 'target', 'x', 1) },
        { requiredKeys: [] }
      ),
      odd,
      fc.constantFrom('direction', 'target', 'extra'),
      (base, value, key) => {
        const candidate = { ...base, [key]: value };
        expect<unknown>(parsePongInput(candidate)).toEqual(
          referencePongInput(candidate)
        );
      }
    ),
    { numRuns: 4000 }
  );
});

test('hand-written Pong stats checks match statsSchema on valid and mutated shapes', () => {
  const playing = states.find((state) => state.phase === 'playing');
  if (playing === undefined) throw new Error('Expected playing state');
  const baseStats = {
    peak: 600,
    rally: 4,
    best: 6,
    collected: 1,
    serveWins: 0,
    freeze: 1,
    impact: 10,
    x: 400,
    y: 300,
  };
  const statsEdits: readonly Record<string, unknown>[] = [
    baseStats,
    { ...baseStats, peak: 2000, freeze: 3, impact: 30 },
    { ...baseStats, peak: 2001 },
    { ...baseStats, freeze: 4 },
    { ...baseStats, impact: 31 },
    { ...baseStats, rally: -1 },
    { ...baseStats, best: 1.5 },
    { ...baseStats, extraKey: 1 },
  ];
  for (const candidate of statsEdits) {
    const json = JSON.stringify({ ...playing, stats: candidate });
    const schemaOk = statsSchema.safeParse(candidate).success;
    const decoded = codec.decode(json);
    expect(decoded !== null).toBe(schemaOk);
    if (decoded !== null) {
      expect(decoded.stats).toEqual(statsSchema.parse(candidate));
      expect(codec.encode(decoded)).toBe(json);
    }
  }
});

const BASE_ARCADE: Arcade = freshArcade('standard');
const SPLIT_ARCADE: Arcade = {
  ...BASE_ARCADE,
  frequency: 'mayhem',
  clock: 45,
  index: 2,
  owner: 'left',
  pickup: { kind: 'surge', x: 500, y: 300, ready: 60 },
  active: 'split',
  remaining: 180,
  beneficiary: 'left',
  held: 0,
  extra: { x: 600, y: 400, vx: 300, vy: 120, cooldown: 5 },
};
const MAGNET_ARCADE: Arcade = {
  ...BASE_ARCADE,
  active: 'magnet',
  remaining: 120,
  beneficiary: 'right',
  held: 30,
};
const ARCADE_EDITS: readonly unknown[] = [
  BASE_ARCADE,
  SPLIT_ARCADE,
  MAGNET_ARCADE,
  { ...SPLIT_ARCADE, extra: null },
  { ...BASE_ARCADE, extra: SPLIT_ARCADE.extra },
  { ...BASE_ARCADE, active: 'surge', remaining: 0 },
  { ...BASE_ARCADE, active: null, remaining: 10 },
  { ...BASE_ARCADE, held: 1 },
  { ...MAGNET_ARCADE, held: 121 },
  { ...SPLIT_ARCADE, remaining: 1441 },
  { ...SPLIT_ARCADE, pickup: { kind: 'surge', x: 1201, y: 300, ready: 60 } },
  { ...SPLIT_ARCADE, pickup: { kind: 'surge', x: 500, y: 801, ready: 60 } },
  { ...SPLIT_ARCADE, extra: { x: -11, y: 400, vx: 300, vy: 0, cooldown: 0 } },
  { ...SPLIT_ARCADE, extra: { x: 600, y: 9, vx: 300, vy: 0, cooldown: 0 } },
  { ...SPLIT_ARCADE, extra: { x: 600, y: 400, vx: 300, vy: 0, cooldown: 61 } },
  { ...BASE_ARCADE, extraKey: 1 },
  null,
];

test('hand-written Pong arcade checks match arcadeSchema on valid and mutated shapes', () => {
  const playing = states.find((state) => state.phase === 'playing');
  if (playing === undefined) throw new Error('Expected playing state');
  for (const candidate of ARCADE_EDITS) {
    const json = JSON.stringify({
      ...playing,
      variant: {
        arcade: candidate,
        scoring: 'classic',
        spin: false,
        curve: 0,
        rally: 0,
        best: 0,
      },
    });
    const schemaOk = arcadeSchema.safeParse(candidate).success;
    const decoded = codec.decode(json);
    expect(decoded !== null).toBe(schemaOk);
    if (decoded !== null) {
      expect(decoded.variant?.arcade).toEqual(arcadeSchema.parse(candidate));
    }
  }
});
