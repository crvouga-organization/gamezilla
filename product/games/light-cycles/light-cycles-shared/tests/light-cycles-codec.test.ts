import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { lightCyclesCodec } from '@product/light-cycles-shared/light-cycles-codec';
import {
  LIGHT_CYCLES_SEATS,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  decodeLightCyclesPosition,
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import {
  decodeTrailRuns,
  encodeTrailRuns,
} from '@product/light-cycles-shared/light-cycles-rle';
import {
  initialLightCyclesState,
  type LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';
import fc from 'fast-check';
import {
  playBots,
  playLightCycles,
  randomSchedule,
} from './light-cycles-fixture';

const config = lightCyclesConfig({ targetScore: 2 });
const codec = lightCyclesCodec(config);

function sampled(states: readonly LightCyclesState[]): LightCyclesState[] {
  return states.filter(
    (state, index) =>
      index % 7 === 0 || state.phase !== states[index - 1]?.phase
  );
}

const reached = fc
  .record({
    seed: fc.integer(),
    count: fc.constantFrom(2 as const, 3 as const, 4 as const),
    density: fc.constantFrom(0.05, 0.5, 3),
  })
  .map(({ seed, count, density }) =>
    sampled(
      playLightCycles(
        config,
        LIGHT_CYCLES_SEATS[count],
        randomSchedule(seed, 1200, count, density)
      )
    )
  );

test('every state reached by random play round-trips through one canonical encoding', () => {
  assertProperty(
    'Light Cycles codec round trip',
    fc.property(reached, (states) => {
      for (const state of states) {
        const encoded = codec.encode(state);
        const decoded = codec.decode(encoded);
        expect(decoded).toEqual(state);
        expect(codec.encode(present(decoded, 'decoded'))).toBe(encoded);
      }
    })
  );
}, 60_000);

test('a mutated encoding is refused unless it is itself a canonical valid state', () => {
  assertProperty(
    'Light Cycles codec strictness',
    fc.property(
      reached,
      fc.nat(),
      fc.nat(),
      fc.constantFrom(...'0123456789;,/.-abcdLRUDxroc'.split('')),
      (states, pick, at, char) => {
        const encoded = codec.encode(
          present(states[pick % states.length], 'states[pick % states.length]')
        );
        const position = at % encoded.length;
        const mutated =
          encoded.slice(0, position) + char + encoded.slice(position + 1);
        const decoded = codec.decode(mutated);
        if (decoded !== null) expect(codec.encode(decoded)).toBe(mutated);
      }
    )
  );
});

function withField(encoded: string, index: number, value: string): string {
  const fields = encoded.split(';');
  fields[index] = value;
  return fields.join(';');
}

test('a running arena accepts only its own rider marks anywhere on the trail', () => {
  for (const count of [2, 3, 4] as const) {
    const start = initialLightCyclesState(config, LIGHT_CYCLES_SEATS[count]);
    for (const mark of ['.', '0', '1', '2', '3', '4', '\n']) {
      const state = {
        ...start,
        phase: 'running' as const,
        trails: start.trails.slice(0, -1) + mark,
      };
      if (mark === '.' || ('0123'.includes(mark) && Number(mark) < count)) {
        expect(codec.decode(codec.encode(state))).toEqual(state);
      } else {
        expect(() => codec.encode(state)).toThrow();
      }
    }
  }
});

test('decode refuses malformed and inconsistent encodings', () => {
  const initial = initialLightCyclesState(config, LIGHT_CYCLES_SEATS[2]);
  const valid = codec.encode(initial);
  expect(valid).toBe(
    'L1;40;28;2;15;2;c;0;1;0,0;-;-;9,6,R1/30,21,L1;;249.a620.b249.'
  );
  const refused = [
    '',
    'garbage',
    `${valid};`,
    `${valid}.`,
    withField(valid, 0, 'L2'),
    withField(valid, 1, '41'),
    withField(valid, 3, '3'),
    withField(valid, 5, '5'),
    withField(valid, 5, '3'),
    withField(valid, 6, 'q'),
    withField(valid, 7, '-1'),
    withField(valid, 7, '1.5'),
    withField(valid, 7, '01'),
    withField(valid, 7, '90'),
    withField(valid, 8, '0'),
    withField(valid, 8, '16'),
    withField(valid, 9, '3,0'),
    withField(valid, 9, '0'),
    withField(valid, 10, 'd'),
    withField(valid, 11, '0t'),
    withField(valid, 12, '9,6,R1'),
    withField(valid, 12, '9,6,R1/30,21,L1/30,6,D1'),
    withField(valid, 12, '40,6,R1/30,21,L1'),
    withField(valid, 12, '30,21,L1/30,21,L1'),
    withField(valid, 12, '9,6,X1/30,21,L1'),
    withField(valid, 12, '9,6,R1UU/30,21,L1'),
    withField(valid, 12, '9,6,R1ULD/30,21,L1'),
    withField(valid, 12, '9,6,R1L/30,21,L1'),
    withField(valid, 12, '9,6,R0U/30,21,L1'),
    withField(valid, 12, '9,6,R0/30,21,L1'),
    withField(valid, 13, '0,9,6,t'),
    withField(valid, 13, '0,9,6,r'),
    withField(valid, 14, '249.a620.b248.'),
    withField(valid, 14, '249.a620.b250.'),
    withField(valid, 14, '249.1a620.b249.'),
    withField(valid, 14, '249.a620.b248..'),
    withField(valid, 14, '249.a620.b249.e'),
  ];
  for (const encoded of refused) expect(codec.decode(encoded)).toBeNull();
  expect(
    codec.decode(
      withField(withField(valid, 12, '9,6,R0/30,21,L1'), 13, '0,9,6,r')
    )
  ).not.toBeNull();
  expect(() => codec.encode({ ...initial, round: 0 })).toThrow();
  expect(lightCyclesCodec(lightCyclesConfig()).decode(valid)).toBeNull();
});

test('a crowded four-rider arena stays a few hundred characters', () => {
  const four = lightCyclesConfig({ targetScore: 9 });
  const fourCodec = lightCyclesCodec(four);
  const states = playBots(
    four,
    initialLightCyclesState(four, LIGHT_CYCLES_SEATS[4]),
    1500
  );
  const crowded = states.reduce((most, state) =>
    state.trails.replaceAll('.', '').length >
    most.trails.replaceAll('.', '').length
      ? state
      : most
  );
  const encoded = fourCodec.encode(crowded);
  expect(crowded.trails.replaceAll('.', '').length).toBeGreaterThan(250);
  expect(encoded.length).toBeLessThan(512);
  expect(fourCodec.decode(encoded)).toEqual(crowded);
});

test('decodeLightCyclesPosition caches two adjacent frames for cue and board readers', () => {
  const positionCodec = lightCyclesPositionCodec(2);
  const start = initialLightCyclesState(config, LIGHT_CYCLES_SEATS[2]);
  const next = { ...start, phaseTick: start.phaseTick + 1 };
  const firstPos = positionCodec.encode(start);
  const secondPos = positionCodec.encode(next);
  const first = decodeLightCyclesPosition(firstPos);
  const second = decodeLightCyclesPosition(secondPos);
  expect(first).toEqual(start);
  expect(second).toEqual(next);
  expect(decodeLightCyclesPosition(firstPos)).toBe(first);
  expect(decodeLightCyclesPosition(secondPos)).toBe(second);
  expect(decodeLightCyclesPosition(firstPos)).toBe(first);
  expect(decodeLightCyclesPosition('no-prefix')).toBeNull();
  expect(decodeLightCyclesPosition('lc:not-a-position')).toBeNull();
  expect(decodeLightCyclesPosition(secondPos)).toBe(second);
  expect(encodeTrailRuns('')).toBe('');
  expect(() => encodeTrailRuns('?')).toThrow('unknown Light Cycles trail cell');
  expect(decodeTrailRuns('', 0)).toBe('');
  expect(decodeTrailRuns('0.', 1)).toBeNull();
  expect(decodeTrailRuns('2', 2)).toBeNull();
});

test('successive spectator and simulation frames share the board until its payload changes', () => {
  const quad = lightCyclesPositionCodec(4);
  const base: LightCyclesState = {
    ...lightCyclesStart(4, 3, { trailLimit: 24 }),
    phase: 'running',
    phaseTick: 6,
  };
  for (const read of [decodeLightCyclesPosition, quad.decode]) {
    const first = present(read(quad.encode(base)), 'first frame');
    const moving = { ...base, phaseTick: 7, glide: 0.375 };
    const next = present(read(quad.encode(moving)), 'gliding frame');
    expect(next).toEqual(moving);
    expect(next.riders).toBe(first.riders);
    expect(next.tails).toBe(first.tails);
    const corrected = {
      ...moving,
      riders: base.riders.map((rider, i) =>
        i === 0 ? { ...rider, turns: ['up' as const] } : rider
      ),
    };
    expect(read(quad.encode(corrected))).toEqual(corrected);
    expect(read(quad.encode(base))).toEqual(base);
  }
});

test('recurring boards still validate ticks, storm boundaries, tails and glide', () => {
  const start = lightCyclesStart(4, 3, { trailLimit: 24 });
  const quad = lightCyclesPositionCodec(4);
  const encoded = quad.encode(start);
  const storm = quad.encode({
    ...start,
    arena: 'storm',
    phase: 'running',
    phaseTick: 59,
  });
  for (const read of [decodeLightCyclesPosition, quad.decode]) {
    expect(read(encoded)).toEqual(start);
    for (const tick of ['01', '90', '-1', '9007199254740992'])
      expect(read(withField(encoded, 7, tick))).toBeNull();
    expect(read(storm)).not.toBeNull();
    expect(read(withField(storm, 7, '60'))).toBeNull();
    expect(read(withField(storm, 15, '0/1/2/3'))).toBeNull();
    for (const suffix of [';', ';01', ';1001', ';1;2'])
      expect(read(storm + suffix)).toBeNull();
    expect(read(storm + ';1000')?.glide).toBe(1);
    expect(read(storm)?.glide).toBeUndefined();
  }
});

test('a reused board accepts exactly the same phase ticks as a fresh decoder', () => {
  const rules = lightCyclesConfig({ maxRounds: 2 });
  const play = playLightCycles(
    rules,
    LIGHT_CYCLES_SEATS[2],
    Array.from({ length: 600 }, () => [])
  );
  const warm = lightCyclesCodec(rules);
  for (const phase of ['countdown', 'running', 'round-over', 'completed']) {
    const state = present(
      play.find((one) => one.phase === phase),
      phase
    );
    const encoded = warm.encode(state);
    expect(warm.decode(encoded)).toEqual(state);
    for (const tick of [0, 1, rules.roundOverTicks, rules.countdownTicks, -1]) {
      const changed = withField(encoded, 7, String(tick));
      expect(warm.decode(changed)).toEqual(
        lightCyclesCodec(rules).decode(changed)
      );
    }
  }
});
