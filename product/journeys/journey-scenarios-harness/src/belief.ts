import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export const MOST_UNDER_WAY = 9;

type Case<State extends string> = {
  readonly state: State;
  readonly waiting: readonly number[];
};

type Lands<State extends string> = (
  state: State,
  ticket: number
) => readonly State[];

export type Belief<State extends string, Operation> = {
  readonly begin: (operation: Operation) => number;
  readonly finish: (ticket: number) => void;
  readonly refuse: (ticket: number) => void;
  readonly decide: (ticket: number) => void;
  readonly possible: () => readonly State[];
  readonly known: () => State | null;
};

function distinct<State extends string>(
  cases: readonly Case<State>[]
): readonly Case<State>[] {
  return [...new Map(cases.map((one) => [JSON.stringify(one), one])).values()];
}

function without(waiting: readonly number[], ticket: number): number[] {
  return waiting.filter((other) => other !== ticket);
}

function noLongerWaiting<State extends string>(
  cases: readonly Case<State>[],
  ticket: number
): readonly Case<State>[] {
  return distinct(
    cases.map(({ state, waiting }) => ({
      state,
      waiting: without(waiting, ticket),
    }))
  );
}

function afterOneLanding<State extends string>(
  { state, waiting }: Case<State>,
  lands: Lands<State>
): readonly Case<State>[] {
  return waiting.flatMap((ticket) =>
    lands(state, ticket).map((next) => ({
      state: next,
      waiting: without(waiting, ticket),
    }))
  );
}

function inEveryOrder<State extends string>(
  cases: readonly Case<State>[],
  lands: Lands<State>
): readonly Case<State>[] {
  let reached = cases;
  for (let landed = 0; landed < MOST_UNDER_WAY; landed += 1)
    reached = distinct([
      ...reached,
      ...reached.flatMap((one) => afterOneLanding(one, lands)),
    ]);
  return reached;
}

export function createBelief<State extends string, Operation>(
  initial: State,
  after: (state: State, operation: Operation) => readonly State[]
): Belief<State, Operation> {
  const operations: Operation[] = [];
  const memory: { cases: readonly Case<State>[] } = {
    cases: [{ state: initial, waiting: [] }],
  };
  const possible = (): readonly State[] => [
    ...new Set(memory.cases.map(({ state }) => state)),
  ];
  return {
    begin: (operation) => {
      const ticket = operations.push(operation) - 1;
      const cases = memory.cases.map(({ state, waiting }) => ({
        state,
        waiting: [...waiting, ticket],
      }));
      assert.boundedLength(
        cases[0]?.waiting ?? [],
        MOST_UNDER_WAY,
        'too many operations are still under way to reason about'
      );
      memory.cases = inEveryOrder(cases, (state, landing) =>
        after(state, present(operations[landing], 'a begun operation'))
      );
      return ticket;
    },
    finish: (ticket) => {
      memory.cases = memory.cases.filter(
        ({ waiting }) => !waiting.includes(ticket)
      );
    },
    refuse: (ticket) => {
      const untouched = memory.cases.filter(({ waiting }) =>
        waiting.includes(ticket)
      );
      memory.cases = noLongerWaiting(untouched, ticket);
    },
    decide: (ticket) => {
      memory.cases = noLongerWaiting(memory.cases, ticket);
    },
    possible,
    known: () => {
      const [state, ...others] = possible();
      return others.length === 0 ? (state ?? null) : null;
    },
  };
}

export type Begun = {
  readonly finish: () => void;
  readonly refuse: () => void;
  readonly decide: () => void;
};

export function begun<State extends string, Operation>(
  belief: Belief<State, Operation>,
  operation: Operation
): Begun {
  const ticket = belief.begin(operation);
  return {
    finish: () => {
      belief.finish(ticket);
    },
    refuse: () => {
      belief.refuse(ticket);
    },
    decide: () => {
      belief.decide(ticket);
    },
  };
}
