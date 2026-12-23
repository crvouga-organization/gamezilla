import { present } from '@pkgs/assert-root-shared-ts/present';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { COMMAND_STEPS } from '../src/actions';
import type { Reaction } from '../src/moments';
import { MEMBERS } from '../src/people';
import { EVERYBODY_TARGET } from '../src/targets';
import type { Asked, World } from '../src/world';

export type Commands = SystemScript<World>;

export function openCommands() {
  return EVERYBODY_TARGET.open(exampleSetup('commands', { leaver: null }));
}

export async function signInAll(script: Commands) {
  for (const person of MEMBERS)
    await script.apply(COMMAND_STEPS.signsInAgain, person);
}

export function latest({ moments }: World): Reaction {
  return present(moments.at(-1)?.reactions[0], 'a reaction');
}

export async function ask(
  script: Commands,
  sender: string,
  { name, recipe }: Asked
): Promise<Reaction> {
  const command = present(
    COMMAND_STEPS.commands.find((entry) => entry.name === name),
    name
  );
  await script.apply(command, sender, recipe);
  return script.read(latest);
}
