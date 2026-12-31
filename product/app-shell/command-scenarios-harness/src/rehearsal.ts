import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Change } from '@product/command-contents-harness/database';
import { changesBetween } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { leavesWork } from '@product/command-contents-harness/people-concerned';
import {
  APPLIED,
  verdictsIn,
} from '@product/product-server-harness/product-server';
import type { Stage } from '@product/product-server-harness/stage';
import {
  elsewhere,
  imageOf,
  nowOn,
  onStage,
  reread,
} from '@product/product-server-harness/stage';
import { argumentsAsOf, envelopeWith } from './envelopes';
import type { Request } from './senders';
import type { World } from './world';
import { requestFor, signInOf } from './world';

export type Proposal = Request & { readonly device: Device };
export type Prefer = (
  world: World,
  draw: () => Proposal,
  rng: Rng
) => Proposal | Promise<Proposal>;

const LEFT_TO_CHANCE = 0.3;
const MOST_TRIES = 6;
const MOST_TRIES_TO_CHANGE = 25;
const TRIES_PER_COMMAND = 3;

async function isAccepted(
  world: World,
  copy: Stage,
  { name, args, device }: Rehearsed,
  tries: number
): Promise<boolean> {
  const envelope = envelopeWith(world, device, {
    id: `rehearsal-${String(tries)}`,
    name,
    args,
  });
  const request = requestFor(world, {
    device,
    signIn: signInOf(world, device),
    envelopes: [{ ...envelope, seq: envelope.seq + tries }],
    isModified: false,
  });
  const { value } = await onStage(
    world,
    { stage: copy, trouble: NO_TROUBLE },
    (service) => service.ask(request)
  );
  if (value === null) return false;
  const [verdict] = verdictsIn(value).values();
  return verdict?.status === APPLIED;
}

function onACopy<T>(
  world: World,
  work: (copy: Stage) => Promise<T>
): Promise<T> {
  const { stage } = world;
  const now = { image: imageOf(stage.place), startMs: nowOn(stage) };
  return elsewhere(world, now, work);
}

export function effectOf(
  world: World,
  proposal: Proposal
): Promise<readonly Change[] | null> {
  const { name, device } = proposal;
  const args = argumentsAsOf(world, device, proposal);
  const { contents: before } = world.memory;
  return onACopy(world, async (copy) =>
    (await isAccepted(world, copy, { name, args, device }, 0))
      ? changesBetween(before, reread(copy.place, before))
      : null
  );
}

export const mostlyAccepted: Prefer = async (world, draw, rng) => {
  const first = draw();
  if (rng.next() < LEFT_TO_CHANCE) return first;
  return onACopy(world, async (copy) => {
    let proposal = first;
    for (let tries = 0; tries < MOST_TRIES; tries += 1) {
      const { name, device } = proposal;
      const args = argumentsAsOf(world, device, proposal);
      if (await isAccepted(world, copy, { name, args, device }, tries))
        return proposal;
      proposal = draw();
    }
    return first;
  });
};

export type Rehearsed = {
  readonly device: Device;
  readonly name: string;
  readonly args: JsonValue;
};

type LooksAt = (copy: Stage) => Promise<string | null>;

async function hasAnEffect(
  world: World,
  copy: Stage,
  given: Rehearsed,
  tries: number
): Promise<boolean> {
  if (!(await isAccepted(world, copy, given, tries))) return false;
  const { contents: before } = world.memory;
  if (leavesWork(changesBetween(before, reread(copy.place, before))))
    await onStage(world, { stage: copy, trouble: NO_TROUBLE }, (service) =>
      service.background()
    );
  return true;
}

const IDS_PER_COMMAND = 100;

function rehearse(
  world: World,
  draw: () => Proposal,
  whatIsShown: LooksAt
): Promise<readonly Rehearsed[]> {
  return onACopy(world, async (copy) => {
    const before = await whatIsShown(copy);
    const accepted: Rehearsed[] = [];
    const triesOf = new Map<string, number>();
    for (let tries = 0; tries < MOST_TRIES_TO_CHANGE; tries += 1) {
      const proposal = draw();
      const { device, name } = proposal;
      const sofar = triesOf.get(name) ?? 0;
      if (sofar === TRIES_PER_COMMAND) continue;
      triesOf.set(name, sofar + 1);
      const made = tries * IDS_PER_COMMAND;
      const args = argumentsAsOf(world, device, proposal, made);
      const given = { device, name, args };
      if (!(await hasAnEffect(world, copy, given, tries))) continue;
      accepted.push(given);
      if ((await whatIsShown(copy)) !== before) return accepted;
    }
    return [];
  });
}

async function isEnough(
  world: World,
  given: Rehearsed,
  whatIsShown: LooksAt
): Promise<boolean> {
  return onACopy(world, async (copy) => {
    const before = await whatIsShown(copy);
    await hasAnEffect(world, copy, given, 0);
    return (await whatIsShown(copy)) !== before;
  });
}

export async function planToChange(
  world: World,
  draw: () => Proposal,
  whatIsShown: LooksAt
): Promise<readonly Rehearsed[]> {
  const plan = await rehearse(world, draw, whatIsShown);
  if (plan.length > 0)
    world.memory.made += MOST_TRIES_TO_CHANGE * IDS_PER_COMMAND;
  const last = plan.at(-1);
  if (last === undefined || plan.length === 1) return plan;
  return (await isEnough(world, last, whatIsShown)) ? [last] : plan;
}
