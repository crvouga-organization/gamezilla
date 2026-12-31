import { present } from '@platform/assert-shared/present';
import {
  createPostgresCluster,
  scheduleOn,
} from '@platform/storage-scenarios-harness/postgres-cluster';
import type {
  Probe,
  Trouble,
} from '@product/command-contents-harness/connection';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type {
  Change,
  Contents,
  Trace,
} from '@product/command-contents-harness/database';
import { changesBetween } from '@product/command-contents-harness/database';
import {
  leavesWork,
  peopleInvolved,
  peopleLinkedWith,
  peopleNamedIn,
} from '@product/command-contents-harness/people-concerned';
import type { Answer } from '@product/command-contents-harness/phones';
import { trackingWrites } from '@product/command-contents-harness/written-tables';
import type { Unheard } from '@product/product-server-harness/announced-numbers';
import { numbersNobodyHeard } from '@product/product-server-harness/announced-numbers';
import { inVirtualTime } from '@product/product-server-harness/in-virtual-time';
import type {
  Verdict,
  Verdicts,
} from '@product/product-server-harness/product-server';
import {
  APPLIED,
  verdictsIn,
} from '@product/product-server-harness/product-server';
import { LEAVING } from '@product/product-server-harness/rights';
import type { Outcome, Snapshot } from '@product/product-server-harness/stage';
import {
  imageOf,
  nowOn,
  onStage,
  reread,
  snapshotOf,
} from '@product/product-server-harness/stage';
import type { Ran, Start } from './undisturbed';
import {
  afterCatchingUp,
  BETWEEN_SAVES_MS,
  finishesOwnOldWork,
  linesOf,
  ranOutOfTime,
  unlikeEveryOrder,
} from './undisturbed';
import type { Delivery, NextTrouble, World } from './world';
import { requestFor, troubleFor } from './world';

export type Reaction = {
  readonly delivery: Delivery;
  readonly answer: Answer;
  readonly verdicts: Verdicts;
};

export type Moment = {
  readonly kind: 'saves' | 'background' | 'again';
  readonly trouble: NextTrouble['kind'];
  readonly struck: boolean;
  readonly askedAgain: boolean;
  readonly fromMs: number;
  readonly untilMs: number;
  readonly reactions: readonly Reaction[];
  readonly before: Contents;
  readonly after: Contents;
  readonly changes: readonly Change[];
  readonly failures: readonly string[];
  readonly involved: ReadonlySet<string>;
  readonly goneBefore: ReadonlySet<string>;
  readonly goneAfter: ReadonlySet<string>;
  readonly answeredBefore: Verdicts;
  readonly unlike: readonly Trace[] | null;
  readonly unheard: readonly Unheard[];
};

type Reply = Answer | null;

const MOST_TRIES = 4;
const NOBODY_ANSWERED: Answer = {
  status: 0,
  text: 'no answer',
  failures: [],
};

async function sendAlone(
  world: World,
  delivery: Delivery,
  probe?: Probe,
  trouble: Trouble = NO_TROUBLE
): Promise<Outcome<Answer>> {
  const { stage } = world;
  const received: { answer: Reply } = { answer: null };
  const { value, struck } = await onStage(
    world,
    { stage, trouble, probe },
    async (service) => {
      const { status, text, afterwards } = await service.serve(
        requestFor(world, delivery)
      );
      received.answer = { status, text, failures: [] };
      return { status, text, failures: await afterwards };
    }
  );
  return { value: value ?? received.answer, struck };
}

async function sendAtOnce(
  world: World,
  deliveries: readonly Delivery[]
): Promise<readonly Reply[]> {
  const { session, place, server } = world.stage;
  const { database, hub, rooms, files, written } = place;
  const { service } = server;
  const cluster = createPostgresCluster(database, scheduleOn(session));
  const connect = async () =>
    world.parts.connection(
      trackingWrites(
        await cluster.connect({
          name: 'server',
          pooled: true,
          connections: 1,
          connectionOf: (connection) => connection,
        }).client,
        written
      )
    );
  const answers = await inVirtualTime(session, () =>
    service.on({ connect, hub, rooms, files }, () =>
      Promise.all(
        deliveries.map((delivery) => service.ask(requestFor(world, delivery)))
      )
    )
  );
  await cluster.close();
  return answers;
}

const isFinal = (reply: Reply): reply is Answer =>
  reply !== null && reply.status < 500;

async function repeatUntilAnswered(
  world: World,
  delivery: Delivery,
  first: Reply,
  probe?: Probe
): Promise<Reaction> {
  let reply = first;
  for (let tries = 1; tries < MOST_TRIES && !isFinal(reply); tries += 1)
    reply = (await sendAlone(world, delivery, probe)).value;
  const answer = reply ?? NOBODY_ANSWERED;
  return { delivery, answer, verdicts: verdictsIn(answer) };
}

export function ordersOf<T>(items: readonly T[]): readonly (readonly T[])[] {
  return items.reduce<readonly (readonly T[])[]>(
    (orders, item) =>
      orders.flatMap((order) =>
        [...order, item].map((_, index) => order.toSpliced(index, 0, item))
      ),
    [[]]
  );
}

const isAccepted = ({ verdicts }: Reaction): boolean =>
  [...verdicts.values()].some(({ status }) => status === APPLIED);

const HAS_LEFT: Verdict = { status: APPLIED, code: null, message: null };

function verdictOnLeaving(
  contents: Contents,
  { delivery: { device, envelopes }, answer }: Reaction
): readonly (readonly [string, Verdict])[] {
  const rows = [...(contents.get('profile_account_privacy')?.values() ?? [])];
  const isGone = rows.some(
    (row) => row['owner_id'] === device.member && row['deletion_at'] !== null
  );
  return isGone && answer.status === 401
    ? envelopes
        .filter(({ name }) => name === LEAVING)
        .map(({ id }) => [id, HAS_LEFT])
    : [];
}

const oneByOne = (delivery: Delivery): readonly Delivery[] =>
  delivery.envelopes.map((envelope) => ({
    ...delivery,
    envelopes: [envelope],
  }));

function undisturbedOrders(
  reactions: readonly Reaction[]
): readonly (readonly Delivery[])[] {
  const all = [...new Set(reactions.map(({ delivery }) => delivery))];
  const [only, ...others] = all;
  if (only === undefined) return [[]];
  if (others.length === 0) return [oneByOne(only)];
  const accepted = all.filter((delivery) =>
    reactions.some(
      (reaction) => reaction.delivery === delivery && isAccepted(reaction)
    )
  );
  return [
    ...ordersOf(all),
    ...(accepted.length < all.length ? ordersOf(accepted) : []),
  ];
}

function startOf(
  { memory, stage }: World,
  deliveries: readonly Delivery[]
): Start {
  const image = imageOf(stage.place);
  const before: Snapshot = {
    contents: memory.contents,
    rooms: image.rooms,
    files: image.files,
  };
  return {
    image,
    before,
    startMs: nowOn(stage),
    known: deliveries.flatMap(({ envelopes }) =>
      envelopes.flatMap(({ id, args }) => [id, args])
    ),
  };
}

async function compared(
  world: World,
  start: Start,
  { kind, reactions, changes }: Pick<Moment, 'kind' | 'reactions' | 'changes'>
): Promise<readonly Trace[]> {
  const { memory, stage } = world;
  const { before, startMs, known } = start;
  const isRound = kind === 'background';
  const isAgain = kind === 'again';
  const catchesUp = isRound || isAgain || leavesWork(changes);
  const tookMs = nowOn(stage) - startMs;
  const after = snapshotOf(stage.place, memory.contents);
  const image = imageOf(stage.place);
  const found: Ran = {
    lines: catchesUp
      ? await afterCatchingUp(world, start, image)
      : linesOf({ before, after, startMs, known }),
    answers: reactions.flatMap((reaction) => [
      ...reaction.verdicts,
      ...verdictOnLeaving(after.contents, reaction),
    ]),
  };
  if (!isAgain && ranOutOfTime(found)) return [];
  const judgesRooms =
    isRound ||
    (new Set(reactions.flatMap(({ delivery }) => delivery.envelopes)).size ===
      1 &&
      reactions.some(isAccepted));
  return unlikeEveryOrder(world, start, {
    found,
    image,
    orders: isAgain ? [[]] : undisturbedOrders(reactions),
    catchesUp,
    tookMs,
    judgesRooms,
  });
}

function touch(
  { people, touched, memory, stage }: World,
  { reactions, changes }: Pick<Moment, 'reactions' | 'changes'>
): ReadonlySet<string> {
  const involved = peopleInvolved(
    people,
    memory.contents,
    reactions.map(({ delivery: { device, envelopes } }) => ({
      person: device.person,
      args: envelopes.map(({ args }) => args).join('\n'),
    })),
    nowOn(stage)
  );
  const rows = changes.map(({ before, after }) => [before, after]);
  for (const person of involved.union(peopleNamedIn(people, rows.flat())))
    touched.add(person);
  return peopleLinkedWith(people, involved, rows);
}

type Known = Pick<Moment, 'goneBefore' | 'goneAfter' | 'answeredBefore'>;

function rememberAnswers(
  { answered, gone, memory }: World,
  reactions: readonly Reaction[]
): Known {
  const goneBefore = new Set(gone);
  const answeredBefore = new Map<string, Verdict>();
  for (const reaction of reactions) {
    const { delivery, verdicts } = reaction;
    if (verdictOnLeaving(memory.contents, reaction).length > 0)
      gone.add(delivery.device.person);
    for (const { id, name } of delivery.envelopes) {
      const verdict = verdicts.get(id);
      const first = answered.get(id);
      if (first !== undefined) answeredBefore.set(id, first);
      else if (verdict !== undefined) answered.set(id, verdict);
      if (name === LEAVING && verdict?.status === APPLIED)
        gone.add(delivery.device.person);
    }
  }
  return { goneBefore, goneAfter: new Set(gone), answeredBefore };
}

type Happened = Pick<
  Moment,
  'kind' | 'reactions' | 'trouble' | 'struck' | 'askedAgain' | 'fromMs'
> & {
  readonly failures?: readonly string[];
  readonly start: Start | null;
};

async function remember(
  world: World,
  { start, failures = [], ...happened }: Happened
): Promise<void> {
  const { reactions } = happened;
  const { memory, stage, moments } = world;
  const untilMs = nowOn(stage);
  const before = memory.contents;
  const after = reread(stage.place, before);
  const changes = changesBetween(before, after);
  const { announced } = stage.place.hub;
  const unheard = numbersNobodyHeard(changes, announced.slice(memory.heard));
  memory.heard = announced.length;
  const involved = touch(world, { reactions, changes });
  memory.contents = after;
  const isJudged =
    happened.kind !== 'again' || finishesOwnOldWork(reactions, changes, before);
  const unlike =
    start === null || !isJudged
      ? null
      : await compared(world, start, { ...happened, changes });
  moments.push({
    ...happened,
    ...rememberAnswers(world, reactions),
    untilMs,
    before,
    after,
    changes,
    involved,
    failures: [
      ...failures,
      ...reactions.flatMap(({ answer }) => answer.failures),
    ],
    unlike,
    unheard,
  });
  await stage.session.advanceTime(BETWEEN_SAVES_MS);
}

async function repliesTo(
  world: World,
  sent: readonly Delivery[],
  trouble: NextTrouble
): Promise<{
  readonly replies: readonly Reply[];
  readonly struck: boolean;
  readonly retry?: Probe;
}> {
  const [first, ...others] = sent;
  if (others.length === 0 || trouble.kind === 'arrives twice')
    world.faults.visit(
      'nextRequestArrivesTwice',
      [],
      trouble.kind === 'arrives twice'
    );
  if (others.length > 0 || trouble.kind === 'arrives twice')
    return {
      replies: await sendAtOnce(world, sent),
      struck: trouble.kind === 'arrives twice',
    };
  const retry = { armed: trouble.stopOnRetry === true, reached: false };
  const probe = { recorder: world.faults, background: false, retry };
  const { value, struck } = await sendAlone(
    world,
    present(first, 'a delivery'),
    probe,
    trouble
  );
  return {
    replies: [value],
    struck,
    ...(struck && !retry.reached
      ? { retry: { ...probe, resending: true } }
      : {}),
  };
}

export async function send(
  world: World,
  deliveries: readonly Delivery[]
): Promise<void> {
  const trouble = troubleFor(world, deliveries);
  const isPlain =
    trouble.kind === 'none' &&
    deliveries.flatMap(({ envelopes }) => envelopes).length === 1;
  const start = isPlain ? null : startOf(world, deliveries);
  const fromMs = nowOn(world.stage);
  const sent =
    trouble.kind === 'arrives twice'
      ? [...deliveries, ...deliveries]
      : deliveries;
  const { replies, struck, retry } = await repliesTo(world, sent, trouble);
  const reactions: Reaction[] = [];
  for (const [index, delivery] of sent.entries())
    reactions.push(
      await repeatUntilAnswered(world, delivery, replies[index] ?? null, retry)
    );
  await remember(world, {
    kind: 'saves',
    trouble: trouble.kind,
    struck,
    askedAgain: replies.some((reply) => !isFinal(reply)),
    fromMs,
    reactions,
    start,
  });
}

export async function sendQuietly(
  world: World,
  delivery: Delivery
): Promise<Reaction> {
  await send(world, [delivery]);
  return present(world.moments.at(-1)?.reactions[0], 'a reaction');
}

export async function sendAgain(
  world: World,
  deliveries: readonly Delivery[]
): Promise<void> {
  const fromMs = nowOn(world.stage);
  const start = startOf(world, deliveries);
  const reactions: Reaction[] = [];
  for (const delivery of deliveries)
    reactions.push(await repeatUntilAnswered(world, delivery, null));
  await remember(world, {
    kind: 'again',
    trouble: 'none',
    struck: false,
    askedAgain: false,
    fromMs,
    reactions,
    start,
  });
}

export async function workInBackground(
  world: World,
  trouble: Trouble
): Promise<void> {
  const { stage } = world;
  const fromMs = nowOn(stage);
  const start = trouble.kind === 'none' ? null : startOf(world, []);
  const { value, struck } = await onStage(
    world,
    { stage, trouble, probe: { recorder: world.faults, background: true } },
    (service) => service.background()
  );
  await remember(world, {
    kind: 'background',
    trouble: trouble.kind,
    struck,
    askedAgain: false,
    fromMs,
    reactions: [],
    failures: value ?? [],
    start,
  });
}

export const isAlone = ({ reactions }: Moment): boolean =>
  new Set(
    reactions.flatMap(({ delivery }) => delivery.envelopes.map(({ id }) => id))
  ).size === 1;
