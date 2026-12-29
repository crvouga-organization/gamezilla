import fc from 'fast-check';

export const PLAYERS_WAIT_MS = 10_000;
export type Action =
  | {
      readonly does:
        | 'move'
        | 'last-move'
        | 'leave'
        | 'return'
        | 'go-deaf'
        | 'drop-out';
      readonly who: number;
    }
  | {
      readonly does:
        | 'room-sleeps'
        | 'room-notices-who-is-gone'
        | 'everybody-is-cut-off'
        | 'ask';
    }
  | { readonly does: 'wait'; readonly ms: number }
  | {
      readonly does: 'crash';
      readonly order: readonly number[];
      readonly later: number;
      readonly isStartedAgain: boolean;
    };
const watcher = fc.constantFrom('nobody', 'new app', 'old app');
export type Evening = {
  readonly watcher: string;
  readonly actions: readonly Action[];
};

export const PLAYERS = 2;
const PEOPLE = 3;

function anAction(backWithinMs: number, asks: boolean): fc.Arbitrary<Action> {
  const by = (does: Extract<Action, { who: number }>['does'], people: number) =>
    fc.nat(people - 1).map((who): Action => ({ does, who }));
  const room = (action: Action) => fc.constant(action);
  return fc.oneof(
    { weight: 12, arbitrary: by('move', PLAYERS) },
    { weight: 1, arbitrary: by('last-move', PLAYERS) },
    { weight: 2, arbitrary: by('leave', PEOPLE) },
    { weight: 6, arbitrary: by('return', PEOPLE) },
    { weight: 3, arbitrary: by('go-deaf', PEOPLE) },
    { weight: 2, arbitrary: by('drop-out', PEOPLE) },
    { weight: 4, arbitrary: room({ does: 'room-sleeps' }) },
    { weight: 2, arbitrary: room({ does: 'room-notices-who-is-gone' }) },
    { weight: 1, arbitrary: room({ does: 'everybody-is-cut-off' }) },
    { weight: asks ? 1 : 0, arbitrary: room({ does: 'ask' }) },
    {
      weight: 1,
      arbitrary: fc
        .nat(PLAYERS_WAIT_MS)
        .map((ms): Action => ({ does: 'wait', ms })),
    },
    {
      weight: 3,
      arbitrary: fc.record({
        does: fc.constant('crash' as const),
        order: fc.shuffledSubarray([0, 1, 2], { minLength: PEOPLE }),
        later: fc.nat(backWithinMs),
        isStartedAgain: fc.boolean(),
      }),
    }
  );
}

export function evenings(options: {
  readonly backWithinMs: number;
  readonly asks: boolean;
}): fc.Arbitrary<Evening> {
  return fc.record({
    watcher,
    actions: fc.array(anAction(options.backWithinMs, options.asks), {
      minLength: 5,
      maxLength: 60,
      size: 'max',
    }),
  });
}
