import { present } from '@platform/assert-shared/present';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Belief } from './belief';
import { isDevice } from './cast';
import { takeTurn } from './errands';
import type { JourneyWorld } from './journey-world';
import { mayChooseMore, worldOf } from './journey-world';

export type Command<Args extends JsonValue[]> = {
  readonly name: string;
  readonly weight?: number;
  readonly leadsTo?: readonly string[];
  readonly whileAway?: boolean;
  readonly options: (world: JourneyWorld) => readonly Args[];
  readonly act: (
    s: ProductHarness,
    world: JourneyWorld,
    ...args: Args
  ) => Promise<void>;
};

export type JourneyCommand = CatalogAction<ProductHarness> & {
  readonly leadsTo: readonly string[];
};

const UNTRIED_WEIGHS_MORE = 100;

function sameArgs(
  option: readonly JsonValue[],
  args: readonly JsonValue[]
): boolean {
  return JSON.stringify(option) === JSON.stringify(args);
}

export async function perform<Args extends readonly unknown[]>(
  { act }: { readonly act: (s: ProductHarness, ...args: Args) => unknown },
  s: ProductHarness,
  ...args: NoInfer<Args>
): Promise<void> {
  await act(s, ...args);
}

function isAtHand(
  { model }: JourneyWorld,
  [device]: readonly JsonValue[]
): boolean {
  return !isDevice(device) || model.devices[device].app !== 'away';
}

export function defineCommand<Args extends JsonValue[]>({
  name,
  weight = 1,
  leadsTo = [],
  whileAway = false,
  options: allOptions,
  act,
}: Command<Args>): JourneyCommand {
  const options = (world: JourneyWorld) =>
    allOptions(world).filter((args) => whileAway || isAtHand(world, args));
  const action = defineAction<ProductHarness, Args>({
    name,
    weight,
    enabled: (s) => options(worldOf(s)).length > 0,
    sample: (s) => {
      const offered = options(worldOf(s));
      return (rng) =>
        present(
          offered[Math.floor(rng.next() * offered.length)],
          `an option of ${name}`
        );
    },
    act: (s, ...args) => {
      const world = worldOf(s);
      const validWhenAsked = options(world).some((option) =>
        sameArgs(option, args)
      );
      return takeTurn(s, name, async () => {
        const chosen = options(world).find((option) => sameArgs(option, args));
        if (chosen !== undefined) await act(s, world, ...chosen);
        else if (!validWhenAsked)
          world.hands.impossible.push(`${name} ${args.join(' ')}`);
      });
    },
  });
  return { ...action, leadsTo };
}

export function defineChoice<Args extends JsonValue[]>(
  choice: Command<Args>
): JourneyCommand {
  return defineCommand({
    ...choice,
    options: (world) => (mayChooseMore(world) ? choice.options(world) : []),
  });
}

function withAllItLeadsTo(
  first: JourneyCommand,
  commands: readonly JourneyCommand[]
): readonly string[] {
  const reached = new Set([first]);
  for (const { leadsTo } of reached)
    for (const command of commands)
      if (leadsTo.includes(command.name)) reached.add(command);
  return [...reached].map(({ name }) => name);
}

export function untriedFirst(
  commands: readonly JourneyCommand[]
): readonly CatalogAction<ProductHarness>[] {
  const tried = new Set<string>();
  return commands.map((command) => {
    const within = withAllItLeadsTo(command, commands);
    return {
      ...command,
      weight: async (s) => {
        const usual = await command.weight(s);
        return within.every((name) => tried.has(name))
          ? usual
          : usual * UNTRIED_WEIGHS_MORE;
      },
      act: async (s, ...args) => {
        tried.add(command.name);
        await command.act(s, ...args);
      },
    };
  });
}

export function could<State extends string, Operation>(
  belief: Belief<State, Operation>,
  state: State
): boolean {
  return belief.possible().includes(state);
}

export function is<State extends string, Operation>(
  belief: Belief<State, Operation>,
  state: State
): boolean {
  return belief.known() === state;
}
