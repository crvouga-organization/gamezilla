import { present } from '@platform/assert-shared/present';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Trouble } from '@product/command-contents-harness/connection';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Change } from '@product/command-contents-harness/database';
import { changesBetween } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { GUESTS } from '@product/command-contents-harness/people';
import { effectsIn } from '@product/command-scenarios-harness/housekeeping';
import {
  deviceNamed,
  signInOf,
} from '@product/command-scenarios-harness/world';
import {
  between,
  oneOf,
  recipeFor,
} from '@product/product-server-harness/arguments';
import type { Finding } from '@product/product-server-harness/door';
import { DOORS, doorNamed } from '@product/product-server-harness/doors';
import { tokenOf } from '@product/product-server-harness/requests';
import type { Stage } from '@product/product-server-harness/stage';
import {
  elsewhere,
  imageOf,
  nowOn,
  onStage,
  reread,
} from '@product/product-server-harness/stage';
import type { Asked } from './questions';
import type { AskingWorld } from './readers';
import { replyOn, stageFor } from './readers';
import type { Reply } from './replies';
import { NO_REPLY, replyFrom } from './replies';
import type { Wish } from './wishes';
import { argumentsOn, troubleAhead } from './wishes';

const MOST_KNOCKS = 6;

type Wanted = { readonly device: Device; readonly asked: Asked };

type Visit = {
  readonly asked: Asked;
  readonly reply: Reply;
  readonly isStruck: boolean;
  readonly failures: readonly string[];
  readonly wrong: string | null;
};

const NO_ANSWER: Finding = { status: 'no answer', content: null };

const replyOf = ({ status, content, response }: Finding): Reply =>
  response === undefined
    ? { ...NO_REPLY, status, content }
    : replyFrom(response);

async function visit(
  world: AskingWorld,
  stage: Stage,
  { device, asked }: Wanted,
  trouble: Trouble | null
): Promise<Visit> {
  const signIn = signInOf(world, device);
  const failures: string[] = [];
  const { knock } = doorNamed(asked.question);
  const probe = { recorder: world.faults, background: false, isQuestion: true };
  const { value, struck } = await onStage(
    world,
    { stage, trouble: trouble ?? NO_TROUBLE, ...(trouble && { probe }) },
    (service) =>
      knock(
        {
          stage,
          device,
          token: signIn && tokenOf(device.person, signIn.session),
          ask: async (request) => {
            const answer = await service.ask(world.parts.request(request));
            failures.push(...answer.failures);
            return answer;
          },
        },
        asked.params
      )
  );
  return {
    asked,
    reply: replyOf(value ?? NO_ANSWER),
    isStruck: struck,
    failures,
    wrong: value?.wrong ?? null,
  };
}

async function truthOn(
  world: AskingWorld,
  stage: Stage,
  { device, asked }: Wanted
): Promise<Reply> {
  const { params } = asked;
  const { expects, sameAs } = doorNamed(asked.question);
  if (sameAs !== undefined)
    return replyOn(world, stage, {
      device: deviceNamed(world, GUESTS[0]),
      asked: sameAs(params),
    });
  const { reply } = await visit(world, stage, { device, asked }, null);
  const isUsual = reply.status === 'ok' && !world.gone.has(device.person);
  return isUsual && expects !== undefined
    ? { ...reply, content: expects(params) }
    : reply;
}

const currentAt = (
  world: AskingWorld,
  stage: Stage,
  device: Device,
  visits: readonly Visit[]
): Promise<readonly Reply[]> =>
  elsewhere(
    world,
    { image: imageOf(stage.place), startMs: nowOn(stage) },
    async (fresh) => {
      const replies: Reply[] = [];
      for (const { asked } of visits)
        replies.push(await truthOn(world, fresh, { device, asked }));
      return replies;
    }
  );

function effectsSince(
  world: AskingWorld,
  stage: Stage,
  visits: readonly Visit[]
): readonly Change[] {
  const { memory } = world;
  const before = memory.contents;
  memory.contents = reread(stage.place, before);
  const notes = new Set(
    visits.flatMap(({ asked }) => doorNamed(asked.question).mayNoteIn ?? [])
  );
  return effectsIn({
    changes: changesBetween(before, memory.contents),
    untilMs: nowOn(stage),
    after: memory.contents,
  }).filter(({ table }) => !notes.has(table));
}

async function noteWhatWasSeen(
  world: AskingWorld,
  stage: Stage,
  device: Device,
  visits: readonly Visit[]
): Promise<void> {
  if (visits.length === 0) return;
  const effects = effectsSince(world, stage, visits);
  const current = await currentAt(world, stage, device, visits);
  for (const [index, { asked, ...seen }] of visits.entries())
    world.asking.sightings.push({
      ...seen,
      device,
      asked,
      occasion: 'asks',
      hasLeft:
        doorNamed(asked.question).isPersonal && world.gone.has(device.person),
      shown: seen.reply,
      current: present(current[index], 'what a fresh server says'),
      effects,
      unnamed: [],
      atMs: nowOn(stage),
    });
}

const mayChangeAnswers = (door: string): boolean =>
  doorNamed(door).mayNoteIn !== undefined;

async function knockAt(
  world: AskingWorld,
  device: Device,
  wishes: readonly Wish[]
): Promise<void> {
  const stage = stageFor(world, device);
  const visits: Visit[] = [];
  for (const [turn, [question, recipe]] of wishes.entries()) {
    const params = argumentsOn(world, device, recipe);
    if (!doorNamed(question).schema.safeParse(params).success) continue;
    if (mayChangeAnswers(question))
      await noteWhatWasSeen(world, stage, device, visits.splice(0));
    const wanted = { device, asked: { question, params } };
    const trouble = turn === 0 ? troubleAhead(world) : null;
    const first = await visit(world, stage, wanted, trouble);
    visits.push(first);
    if (first.isStruck) visits.push(await visit(world, stage, wanted, null));
  }
  await noteWhatWasSeen(world, stage, device, visits);
}

const online = ({ point, offline }: AskingWorld): readonly Device[] =>
  point.devices.filter(({ name }) => !offline.has(name));

export const knocks = defineAction<AskingWorld, [string, Wish[]]>({
  name: 'knocks',
  weight: 18,
  enabled: (world) => online(world).length > 0,
  sample: (world) => (rng) => {
    const wishes: Wish[] = [];
    const count = between(rng, 1, MOST_KNOCKS);
    for (let index = 0; index < count; index += 1) {
      const [name, { schema }] = oneOf(rng, [...DOORS]);
      wishes.push([name, recipeFor({ name, schema }, rng)]);
    }
    return [oneOf(rng, online(world)).name, wishes];
  },
  act: async (world, name, wishes) => {
    if (!world.offline.has(name))
      await knockAt(world, deviceNamed(world, name), wishes);
  },
});
