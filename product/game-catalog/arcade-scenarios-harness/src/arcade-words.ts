import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { chosen } from '@product/game-scenarios-harness/draws';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import fc from 'fast-check';

const OPTIONS = [
  '1',
  '2',
  '3',
  'training=auto',
  'powers=standard',
  'powers=mayhem',
  'acceleration=flat',
  'acceleration=fast',
  'returns=spin',
  'returns=hyper',
  'scoring=deuce',
  'scoring=rally',
  'scoring=survival',
  'arena=bumpers',
  'arena=portals',
  'arena=barriers',
  'arena=vortex',
  'pace=chill',
  'pace=turbo',
  'paddle=large',
  'paddle=small',
  'compact',
  'grand',
  'circuit',
  'open',
  'labyrinth',
  'portals',
  'storm',
  'speedway',
  'tour',
  'gates',
  'torus',
  'walls',
  'overtime',
  'chill',
  'hyper',
  'finite',
  'infinite',
  'powers-standard',
  'powers-overdrive',
] as const;

const INPUTS: readonly unknown[] = [
  { kind: 'direction', direction: -1 },
  { kind: 'direction', direction: 0 },
  { kind: 'direction', direction: 1 },
  { kind: 'target', target: 0 },
  { kind: 'target', target: 0.25 },
  { kind: 'target', target: 0.5 },
  { kind: 'target', target: 0.75 },
  { kind: 'target', target: 1 },
  { heading: 'up' },
  { heading: 'down' },
  { heading: 'left' },
  { heading: 'right' },
  { heading: 'up', drive: 'boost' },
  { heading: 'left', drive: 'brake' },
];

export type MatchChoice = {
  readonly seed: number;
  readonly options: readonly string[];
  readonly underway: boolean;
};

const MOST_OPTIONS = 8;
const LONGEST_COUNTDOWN_TICKS = 600;

export const MATCH_INPUTS = fc.record({
  seed: fc.nat({ max: 1_000_000 }),
  options: fc.array(fc.nat({ max: 9999 }), { maxLength: MOST_OPTIONS }),
  underway: fc.boolean(),
});

function isMatchInput(value: unknown): value is {
  readonly seed: number;
  readonly options: readonly number[];
  readonly underway?: boolean;
} {
  return typeof value === 'object' && value !== null && 'seed' in value;
}

export function matchChoice(
  words: readonly string[],
  input: unknown
): MatchChoice {
  if (!isMatchInput(input)) return { seed: 0, options: [], underway: false };
  const { seed, options, underway = false } = input;
  return {
    seed,
    underway,
    options:
      words.length === 0 ? [] : options.map((option) => chosen(words, option)),
  };
}

export function passCountdown(
  { phase }: Pick<RegisteredSimulation, 'phase'>,
  match: { readonly current: () => unknown; readonly tick: () => void }
): void {
  for (let left = LONGEST_COUNTDOWN_TICKS; left > 0; left -= 1) {
    if (phase?.(match.current()) !== 'countdown') return;
    match.tick();
  }
}

export function startingPosition(
  game: SimulationHarnessGame,
  simulation: RegisteredSimulation,
  { options }: MatchChoice,
  seed: string
): string {
  const { configuration } = game.shared.registration.rules;
  return options.reduce(
    (position, option) => configuration?.apply(position, option) ?? position,
    simulation.codec.encode(simulation.initialize(seed))
  );
}

export function arcadeOptions(game: SimulationHarnessGame): readonly string[] {
  const { rules, simulation } = game.shared.registration;
  const { configuration } = rules;
  if (configuration === undefined || simulation === undefined) return [];
  const start = simulation.codec.encode(simulation.initialize('options'));
  return [
    ...new Set([...(game.configurationChoices ?? []), ...OPTIONS]),
  ].filter((word) => configuration.apply(start, word) !== null);
}

function withRound(value: unknown, round: number | null): unknown {
  return round === null || typeof value !== 'object' || value === null
    ? value
    : { ...value, round };
}

export function arcadeInputs(
  game: SimulationHarnessGame,
  simulation: RegisteredSimulation,
  state: unknown
): readonly unknown[] {
  const known = game.simulationFixtures.examples.flatMap(({ inputs }) =>
    inputs.map(({ value }) => value)
  );
  const round = simulation.rounds?.current(state) ?? null;
  const texts = new Set(
    [...INPUTS, ...known]
      .map((value) => withRound(value, round))
      .filter((value) => simulation.parseInput(value) !== null)
      .map((value) => JSON.stringify(value))
  );
  return [...texts].map((text): unknown => JSON.parse(text));
}
