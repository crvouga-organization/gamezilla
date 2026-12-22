import { MUTATION_ACTIONS } from '@libs/permissions-shared-ts/mutation-actions';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { startingPoint } from '../src/starting-point';

export type Rights = Readonly<Record<string, string>>;

function declare(rights: Rights): void {
  for (const [command, right] of Object.entries(rights))
    Reflect.set(MUTATION_ACTIONS, command, right);
}

export async function withRights<T>(
  wrong: Rights,
  work: () => Promise<T>
): Promise<T> {
  await startingPoint();
  const declared = Object.fromEntries(
    Object.keys(wrong).map((command) => [
      command,
      present(MUTATION_ACTIONS[command], `the right that ${command} needs`),
    ])
  );
  declare(wrong);
  try {
    return await work();
  } finally {
    declare(declared);
  }
}

export function withBrokenRights(
  target: ScenarioTarget,
  wrong: Rights
): ScenarioTarget {
  return {
    ...target,
    play: (...asked) => withRights(wrong, () => target.play(...asked)),
  };
}
