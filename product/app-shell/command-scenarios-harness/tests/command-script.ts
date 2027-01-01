import { present } from '@platform/assert-shared/present';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import type { Action } from '@platform/test-runtime-shared/effect';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { MEMBERS } from '@product/command-contents-harness/people';
import { recipeFor } from '@product/product-server-harness/arguments';
import { commandNamed } from '@product/product-server-harness/commands';
import { nowOn } from '@product/product-server-harness/stage';
import { COMMAND_STEPS } from '../src/actions';
import type { Asked } from '../src/envelopes';
import type { Reaction } from '../src/moments';
import { EVERYBODY_TARGET } from '../src/targets';
import { deviceNamed, type World } from '../src/world';

export type Commands = SystemScript<World>;

export function openCommands() {
  return EVERYBODY_TARGET.open(exampleSetup('commands', { leaver: null }));
}

export async function signInAll(script: Commands) {
  for (const person of MEMBERS)
    await script.apply(COMMAND_STEPS.signsInAgain, person);
}

const A_WHILE_MS = 61_000;

const { leavesRoom, meetsForALiveMatch } = COMMAND_STEPS.rooms;

async function ifPossible<Args extends unknown[]>(
  script: Commands,
  step: Action<World, Args>,
  ...args: Args
): Promise<void> {
  const { enabled = () => true } = step;
  if (await script.read(enabled)) await script.apply(step, ...args);
}

async function isLeftAloneInAMatch(
  script: Commands,
  device: string
): Promise<void> {
  const opponent = device === 'cleo' ? 'moderator' : 'cleo';
  await ifPossible(script, meetsForALiveMatch, device, opponent);
  await ifPossible(script, leavesRoom, opponent, 0);
  await script.advanceTime(A_WHILE_MS);
}

const PHONE_SEARCH = {
  timeControl: '5+0',
  spaceControl: { clientId: 'phone', token: 'proof' },
};

export async function acceptanceRecipe(
  script: Commands,
  name: string,
  rng: Rng,
  device: string
) {
  if (name === 'withdrawPreparedOpponentSearch@v1') {
    const { member, pendingFind } = await script.read((world) => ({
      member: deviceNamed(world, device).member,
      pendingFind: `${nowOn(world.stage)}:pending`,
    }));
    await ask(script, device, {
      name: 'preparedOpponentSearch@v1',
      recipe: { ...PHONE_SEARCH, phase: 'prepare', requestId: pendingFind },
    });
    return {
      requestId: { '#fresh': 0 },
      pendingFind,
      searchId: JSON.stringify([member, pendingFind]),
      spaceControl: PHONE_SEARCH.spaceControl,
    };
  }
  if (name !== 'preparedOpponentSearch@v1')
    return recipeFor(commandNamed(name), rng);
  const now = await script.read(({ stage }) => nowOn(stage));
  return {
    ...PHONE_SEARCH,
    phase: 'prepare',
    requestId: `${now}:prepare`,
  };
}

const FIRST: ReadonlyMap<
  string,
  (script: Commands, device: string) => Promise<unknown>
> = new Map([
  ['claimMultiplayerDraw', isLeftAloneInAMatch],
  ['claimMultiplayerWin', isLeftAloneInAMatch],
  [
    'takeControlAndStopOpponentSearch@v1',
    async (script, device) => {
      await ask(script, device, {
        name: 'findChessOpponent',
        recipe: { ...PHONE_SEARCH, requestId: { '#fresh': 0 } },
      });
    },
  ],
]);

export async function prepareFor(
  script: Commands,
  command: string,
  device: string
): Promise<void> {
  await FIRST.get(command)?.(script, device);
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
