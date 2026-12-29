import { present } from '@platform/assert-shared/present';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { MEMBERS } from '@product/command-contents-harness/people';
import { COMMAND_STEPS } from '../src/actions';
import type { Reaction } from '../src/moments';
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
