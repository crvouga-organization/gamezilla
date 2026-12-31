import { MOST_LETTERS } from '@platform/browser-model-harness/letters';
import type { PaceName } from '@platform/browser-model-harness/pace';
import { PACE_NAMES } from '@platform/browser-model-harness/pace';
import type {
  Scenario,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { createRng } from '@platform/test-runtime-shared/rng';
import { STRIKE_AMID_LETTERS } from './browser-actions';

const OWNER = 0;
const GUESTS = 1 + 2;

export const LETTERS_OF_A_REQUEST = {
  'browser-database/shared-worker': 6,
  'browser-database/leader-election': 4,
} as const;

const DRAWS: Readonly<Record<PaceName, number>> = {
  even: 1,
  'slow messages': 2,
  'slow locks': 1,
  'slow storage': 1,
  'slow starts': 1,
  uneven: 3,
};

type Moment = readonly [letters: number, decisions: number];
type OnTab = (at: number) => ScenarioStep;
type Scene = {
  readonly isLoaded: boolean;
  readonly work: (asker: number) => readonly ScenarioStep[];
  readonly moments: readonly Moment[];
};
type Strike = {
  readonly action: string;
  readonly on: (asker: number) => number;
};

const otherGuest = (guest: number): number => GUESTS - guest;

function count(from: number, to: number): readonly number[] {
  const numbers: number[] = [];
  for (let number = from; number <= to; number += 1) numbers.push(number);
  return numbers;
}

const afterLetters = (from: number, to: number): readonly Moment[] =>
  count(from, to).map((letters) => [letters, 0]);

const afterDecisions = (from: number, to: number): readonly Moment[] =>
  count(from, to).map((decisions) => [0, decisions]);

const save: OnTab = (at) => ({ action: 'save', args: [at, 0] });

const change =
  (action: string, how: string): OnTab =>
  (at) => ({ action, args: [at, 0, { parts: 2, how, pauseMs: 0 }] });

const saveTogether = change('saveTogether', 'one by one');

const COMMITTED = [
  saveTogether,
  change('saveTogether', 'batch'),
  change('saveUrgently', 'one by one'),
  change('readThenSave', 'one by one'),
];

function scenesOf(request: number): readonly Scene[] {
  const ofStatements = afterLetters(0, MOST_LETTERS);
  const ofCommit = afterDecisions(request + 1, 2 * request);
  const alone = (work: OnTab, moments: readonly Moment[]): Scene => ({
    isLoaded: true,
    work: (asker) => [work(asker)],
    moments,
  });
  return [
    alone(save, afterLetters(0, request + 1)),
    alone(change('giveUp', 'one by one'), ofStatements),
    ...COMMITTED.map((work) => alone(work, [...ofStatements, ...ofCommit])),
    { ...alone(save, ofStatements), isLoaded: false },
    {
      ...alone(save, ofStatements),
      work: (asker) => [saveTogether(otherGuest(asker)), save(asker)],
    },
  ];
}

const STRIKES: readonly Strike[] = [...STRIKE_AMID_LETTERS].flatMap((action) =>
  action.endsWith('OtherTabs')
    ? [{ action, on: otherGuest }]
    : [
        { action, on: () => OWNER },
        { action, on: (asker) => asker },
      ]
);

function lettersOfRequest({ id }: Pick<ScenarioTarget, 'id'>): number {
  const known = Object.entries(LETTERS_OF_A_REQUEST);
  const [, letters] = known.find(([target]) => target === id) ?? [];
  if (letters === undefined) throw new Error(`${id} counts no letters`);
  return letters;
}

export function strikesAmidWork(
  target: Pick<ScenarioTarget, 'id'>
): readonly Pick<Scenario, 'input' | 'steps'>[] {
  const rng = createRng('strikes amid work');
  const either = (): boolean => rng.next() < 0.5;
  const paces = PACE_NAMES.flatMap((pace) =>
    count(1, DRAWS[pace]).map(() => pace)
  );
  return scenesOf(lettersOfRequest(target))
    .flatMap(({ moments, ...scene }) =>
      STRIKES.flatMap((strike) =>
        moments.map((moment) => ({ ...scene, strike, moment }))
      )
    )
    .flatMap((amid) => paces.map((pace) => ({ ...amid, pace })))
    .map(({ isLoaded, work, strike: { action, on }, moment, pace }) => {
      const asker = either() ? 1 : 2;
      return {
        input: {
          tabs: 3,
          announcesFreezing: action === 'stopTimers' || either(),
          announcesClosing: either(),
          pace,
          isLoaded,
        },
        steps: [...work(asker), { action, args: [on(asker), 0, ...moment] }],
      };
    });
}
