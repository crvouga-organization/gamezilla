import { validation } from '@platform/assert-shared/singleton';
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

export function mustBe<Value>(value: Value | null, problem: string): Value {
  validation.ok(value !== null, problem);
  return value;
}
