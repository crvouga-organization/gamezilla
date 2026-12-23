import type { HarnessGame } from './harness-game';

export type GameLaw = { readonly name: string; readonly check: () => void };

export function law(
  game: Pick<HarnessGame, 'label'>,
  name: string,
  check: () => void
): GameLaw {
  return {
    name,
    check: () => {
      try {
        check();
      } catch (cause) {
        throw new Error(`${game.label} breaks "${name}"`, { cause });
      }
    },
  };
}

export function must(check: {
  readonly holds: boolean;
  readonly problem: string;
}): void {
  if (!check.holds) throw new Error(check.problem);
}

export function mustBe<Value>(value: Value | null, problem: string): Value {
  if (value === null) throw new Error(problem);
  return value;
}
