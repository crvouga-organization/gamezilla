import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Device } from '@product/command-contents-harness/people';
import { isDevice } from '@product/command-scenarios-harness/accepted-steps';
import type {
  Proposal,
  Rehearsed,
} from '@product/command-scenarios-harness/rehearsal';
import { planToChange } from '@product/command-scenarios-harness/rehearsal';
import type { Request } from '@product/command-scenarios-harness/senders';
import {
  devicesInUse,
  mostlyThoseWhoMay,
} from '@product/command-scenarios-harness/senders';
import type { World } from '@product/command-scenarios-harness/world';
import { oneOf, recipeFor } from '@product/product-server-harness/arguments';
import { hasRight } from '@product/product-server-harness/rights';
import type { Asked } from './questions';
import { QUESTIONS } from './questions';
import { replyOn } from './readers';
import { commandAbout, namesIn } from './related';

const OWN_SHARE = 0.5;
const NAMED_SHARE = 0.4;
const KINDS_OF_LUCK = 10_000;

type Sight = { readonly looker: Device; readonly asked: Asked };

export type Aim = readonly [looker: string, question: string, luck: number];

type Drawing = { readonly rng: Rng; readonly isAboutStrangers: boolean };

function senderOf(
  world: World,
  { looker, asked }: Sight,
  request: Request,
  { rng, isAboutStrangers }: Drawing
): Device {
  const { name } = request;
  if (!isAboutStrangers && hasRight(looker, name) && rng.next() < OWN_SHARE)
    return looker;
  const named = devicesInUse(world).filter(
    (device) =>
      namesIn(asked).includes(device.member) &&
      device.member !== looker.member &&
      hasRight(device, name)
  );
  return named.length > 0 && rng.next() < NAMED_SHARE
    ? oneOf(rng, named)
    : mostlyThoseWhoMay(world, request, rng);
}

function commandFor(world: World, sight: Sight, drawing: Drawing): Proposal {
  const { looker, asked } = sight;
  const { rng, isAboutStrangers } = drawing;
  const command = commandAbout(asked, rng);
  const near = [
    ...(isAboutStrangers ? [] : [looker.member]),
    ...namesIn(asked),
  ];
  const request = {
    name: command.name,
    recipe: recipeFor(command, rng),
    near,
  };
  return { ...request, device: senderOf(world, sight, request, drawing) };
}

export const aimAt = ({ looker, asked }: Sight, rng: Rng): Aim => [
  looker.name,
  asked.question,
  Math.floor(rng.next() * KINDS_OF_LUCK),
];

export function planFor(
  world: World,
  { looker, asked }: Sight,
  luck: number
): Promise<readonly Rehearsed[]> {
  const rng = createRng(`${asked.question} ${String(luck)}`);
  const drawing = { rng, isAboutStrangers: luck % 2 === 1 };
  return planToChange(
    world,
    () => commandFor(world, { looker, asked }, drawing),
    async (copy) =>
      (await replyOn(world, copy, { device: looker, asked })).content
  );
}

export const isAim = ({ args }: ScenarioStep): boolean => {
  const [looker, question, luck] = args;
  return (
    isDevice(looker) &&
    QUESTIONS.has(String(question)) &&
    typeof luck === 'number' &&
    Number.isInteger(luck) &&
    luck >= 0
  );
};
