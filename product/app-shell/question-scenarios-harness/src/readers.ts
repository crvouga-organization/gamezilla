import { present } from '@platform/assert-shared/present';
import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { MAX_QUERY_BATCH } from '@platform/sync-engine-shared/v2';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type {
  Probe,
  Trouble,
} from '@product/command-contents-harness/connection';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type {
  Change,
  Contents,
} from '@product/command-contents-harness/database';
import { changesBetween } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { effectsIn } from '@product/command-scenarios-harness/housekeeping';
import type { SignIn, World } from '@product/command-scenarios-harness/world';
import { signInOf } from '@product/command-scenarios-harness/world';
import type { Fields } from '@product/product-server-harness/commands';
import { post, tokenOf } from '@product/product-server-harness/requests';
import type { PlaceImage, Stage } from '@product/product-server-harness/stage';
import {
  elsewhere,
  imageOf,
  nowOn,
  onStage,
  reread,
} from '@product/product-server-harness/stage';
import type { Rows } from './news';
import { hearsOfEveryChange, tablesNobodyNamed } from './news';
import type { Asked } from './questions';
import { keyOf, standingQuestionsOf } from './questions';
import type { Reply } from './replies';
import { isUpToDate, repliesIn } from './replies';
import type { Untold } from './told';
import { untoldOf } from './told';

type Seen = {
  readonly signIn: SignIn | null;
  readonly current: Reply;
  readonly image: PlaceImage;
  readonly announcements: number;
  readonly answers: readonly Rows[];
};

export type Reader = {
  readonly device: Device;
  readonly open: Map<string, Asked>;
  readonly held: Map<string, Reply>;
  readonly seen: Map<string, Seen>;
};

export type Surprise = {
  readonly device: Device;
  readonly asked: Asked;
  readonly seen: Seen;
  readonly before: Reply;
  readonly after: Reply;
  readonly contents: Contents;
};

export type Occasion = 'opens' | 'asks' | 'comes back' | 'in the end';

export type Sighting = {
  readonly device: Device;
  readonly asked: Asked;
  readonly occasion: Occasion;
  readonly isStruck: boolean;
  readonly hasLeft: boolean;
  readonly reply: Reply;
  readonly shown: Reply | null;
  readonly current: Reply;
  readonly failures: readonly string[];
  readonly effects: readonly Change[];
  readonly unnamed: readonly string[];
  readonly wrong: string | null;
  readonly atMs: number;
};

export type Asking = {
  readonly readers: Map<string, Reader>;
  readonly sightings: Sighting[];
  readonly surprises: Surprise[];
  readonly untold: Untold[];
  readonly otherServer: Stage;
  readonly memory: { next: Trouble };
};

export type AskingWorld = World & { readonly asking: Asking };

function proofFor(
  { parts }: World,
  one: Asked,
  held: ReadonlyMap<string, Reply>
): Fields {
  const answer = held.get(keyOf(one));
  if (answer === undefined) return {};
  const query = present(parts.app.queries[one.question], 'a question');
  const isStamped = !isResultQuery(query) && query.changesWith !== undefined;
  return { ...(isStamped ? { stamp: '' } : {}), ...answer.proof };
}

function requestFrom(
  world: World,
  { device, held }: Pick<Reader, 'device' | 'held'>,
  asked: readonly Asked[]
): Request {
  const signIn = signInOf(world, device);
  const token = signIn === null ? null : tokenOf(device.person, signIn.session);
  const queries = asked.map((one) => ({
    name: one.question,
    params: one.params,
    supportsRetryableErrors: true,
    ...proofFor(world, one, held),
  }));
  return world.parts.request(
    post(
      '/query',
      { id: device.id, token },
      assertJsonValue(JSON.parse(canonicalJson({ queries })))
    )
  );
}

type Then = { readonly image?: PlaceImage; readonly atMs?: number };

type Query = { readonly device: Device; readonly asked: Asked };

export async function replyOn(
  world: World,
  stage: Stage,
  { device, asked }: Query
): Promise<Reply> {
  const request = requestFrom(world, { device, held: new Map() }, [asked]);
  const { value } = await onStage(
    world,
    { stage, trouble: NO_TROUBLE },
    (service) => service.ask(request)
  );
  return present(repliesIn(value, [asked])[0], 'one answer to one question');
}

export async function freshReplies(
  world: World,
  queries: readonly Query[],
  then: Then = {}
): Promise<readonly Reply[]> {
  if (queries.length === 0) return [];
  const { image = imageOf(world.stage.place), atMs = nowOn(world.stage) } =
    then;
  return elsewhere(world, { image, startMs: atMs }, async (stage) => {
    const replies: Reply[] = [];
    for (const query of queries)
      replies.push(await replyOn(world, stage, query));
    return replies;
  });
}

export const currentReplies = (
  world: World,
  device: Device,
  asked: readonly Asked[],
  then?: Then
): Promise<readonly Reply[]> =>
  freshReplies(
    world,
    asked.map((one) => ({ device, asked: one })),
    then
  );

export const stageFor = (
  { stage, asking, point }: AskingWorld,
  device: Device
): Stage =>
  point.devices.indexOf(device) % 2 === 0 ? stage : asking.otherServer;

function keep({ held }: Reader, one: Asked, reply: Reply): Reply | null {
  const key = keyOf(one);
  const before = held.get(key);
  if (reply.status === 'ok') held.set(key, reply);
  else if (reply.status === 'not_modified' && before !== undefined)
    held.set(key, { ...before, proof: { ...before.proof, ...reply.proof } });
  else if (reply.status === 'denied') held.delete(key);
  return held.get(key) ?? null;
}

async function noteSurprise(
  world: AskingWorld,
  { device, open, seen }: Reader,
  one: Asked,
  after: Reply
): Promise<void> {
  const earlier = seen.get(keyOf(one));
  if (earlier === undefined || !open.has(keyOf(one))) return;
  if (world.gone.has(device.person)) return;
  if (!hearsOfEveryChange(one, device)) return;
  if (earlier.signIn !== signInOf(world, device)) return;
  if (isUpToDate(one, earlier.current, after)) return;
  const [before] = await freshReplies(world, [{ device, asked: one }], {
    image: earlier.image,
    atMs: nowOn(world.stage),
  });
  if (before !== undefined && !isUpToDate(one, before, after))
    world.asking.surprises.push({
      device,
      asked: one,
      seen: earlier,
      before,
      after,
      contents: world.memory.contents,
    });
}

type Look = {
  readonly occasion: Occasion;
  readonly trouble?: Trouble;
};

function effectsSince(memory: AskingWorld['memory'], stage: Stage) {
  const before = memory.contents;
  memory.contents = reread(stage.place, before);
  return effectsIn({
    changes: changesBetween(before, memory.contents),
    untilMs: nowOn(stage),
    after: memory.contents,
  });
}

async function lookOnce(
  world: AskingWorld,
  reader: Reader,
  asked: readonly Asked[],
  { occasion, trouble = NO_TROUBLE }: Look
): Promise<boolean> {
  const { memory, asking, faults, gone } = world;
  const { device } = reader;
  const hasLeft = gone.has(device.person);
  const stage = stageFor(world, device);
  const probe: Probe = {
    recorder: faults,
    background: false,
    isQuestion: true,
  };
  const request = requestFrom(world, reader, asked);
  const { value, struck } = await onStage(
    world,
    { stage, trouble, ...(occasion === 'asks' ? { probe } : {}) },
    (service) => service.ask(request)
  );
  const effects = effectsSince(memory, stage);
  const replies = repliesIn(value, asked);
  const image = imageOf(stage.place);
  const current = await currentReplies(world, device, asked, { image });
  for (const [index, one] of asked.entries()) {
    const reply = present(replies[index], 'a reply');
    const now = present(current[index], 'a current reply');
    await noteSurprise(world, reader, one, now);
    asking.sightings.push({
      device,
      asked: one,
      occasion,
      isStruck: struck,
      hasLeft,
      reply,
      shown: keep(reader, one, reply),
      current: now,
      failures: value?.failures ?? [],
      effects,
      unnamed: await tablesNobodyNamed(world, one, device),
      wrong: null,
      atMs: nowOn(stage),
    });
  }
  const answers = [...reader.held.values()].map(({ tables }) => tables);
  for (const [index, one] of asked.entries())
    reader.seen.set(keyOf(one), {
      signIn: signInOf(world, device),
      current: present(current[index], 'a current reply'),
      image,
      announcements: stage.place.hub.announced.length,
      answers,
    });
  return struck;
}

function inBatches(asked: readonly Asked[]): readonly (readonly Asked[])[] {
  const batches: Asked[][] = [];
  for (const one of asked) {
    const last = batches.at(-1);
    if (last === undefined || last.length === MAX_QUERY_BATCH)
      batches.push([one]);
    else last.push(one);
  }
  return batches;
}

export async function look(
  world: AskingWorld,
  reader: Reader,
  asked: readonly Asked[],
  how: Look
): Promise<void> {
  const { occasion } = how;
  for (const [turn, some] of inBatches(asked).entries()) {
    const isStruck = await lookOnce(
      world,
      reader,
      some,
      turn === 0 ? how : { occasion }
    );
    if (isStruck) await lookOnce(world, reader, some, { occasion });
  }
}

export async function openReader(
  world: AskingWorld,
  device: Device
): Promise<Reader> {
  const { readers } = world.asking;
  const known = readers.get(device.name);
  const reader: Reader = known ?? {
    device,
    open: new Map(
      standingQuestionsOf(device.member).map((one) => [keyOf(one), one])
    ),
    held: new Map(),
    seen: new Map(),
  };
  readers.set(device.name, reader);
  await look(world, reader, [...reader.open.values()], {
    occasion: known === undefined ? 'opens' : 'comes back',
  });
  return reader;
}

export async function everybodyLooksOnceMore(
  world: AskingWorld
): Promise<void> {
  const { readers, surprises, untold } = world.asking;
  for (const reader of readers.values()) {
    await look(world, reader, [...reader.open.values()], {
      occasion: 'in the end',
    });
    for (const surprise of surprises)
      if (surprise.device === reader.device)
        untold.push(...untoldOf(world, reader, surprise));
  }
}
