import { present } from '@platform/assert-shared/present';
import { rowsOn } from '@platform/device-model-harness/device-disk';
import sql from '@platform/sql-shared/sql';
import { QUERY_RECONCILE_INTERVAL_MS } from '@platform/sync-engine-client/subscription-runtime';
import { TICKS_BETWEEN_LOOKS_AT_MOST } from '@platform/sync-engine-snapshots-client/look-schedule';
import { RECONCILE_MAX_TICKS_UNPUSHED } from '@platform/sync-engine-snapshots-client/reconcile-tick';
import { LONGEST_WAIT_MS } from '@platform/sync-engine-snapshots-client/waiting-changes';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Contents } from '@product/command-contents-harness/database';
import { changesBetween } from '@product/command-contents-harness/database';
import { effectsIn } from '@product/command-scenarios-harness/housekeeping';
import { nowOn, onStage } from '@product/product-server-harness/stage';
import { hearsOfEveryChange } from '@product/question-scenarios-harness/news';
import type { Asked } from '@product/question-scenarios-harness/questions';
import {
  keyOf,
  questionNamed,
  standingQuestionsOf,
} from '@product/question-scenarios-harness/questions';
import { freshReplies } from '@product/question-scenarios-harness/readers';
import { trustedForMs } from '@product/question-scenarios-harness/strangers';
import { showsOldNamesOnly, wrongIn } from './app-views';
import type {
  AppWorld,
  Checkpoint,
  LocalRows,
  Phone,
  Running,
  Standing,
  View,
} from './app-world';
import { lookAtServer, openScreen, phoneOf, runningPhones } from './app-world';

const PAUSES_MS = [
  1_000, 4_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 10_000, 10_000,
  10_000,
] as const;
const QUIET_ROUNDS = 2;

const ASKED_AGAIN_AFTER_MS =
  RECONCILE_MAX_TICKS_UNPUSHED * QUERY_RECONCILE_INTERVAL_MS;
const NUMBERS_KNOWN_AFTER_MS =
  (TICKS_BETWEEN_LOOKS_AT_MOST + 1) * QUERY_RECONCILE_INTERVAL_MS;
const LOOKS = 3;

export const MINUTES_WITHOUT_NEWS = ASKED_AGAIN_AFTER_MS / 60_000;
export const MINUTES_WITHOUT_NUMBERS = NUMBERS_KNOWN_AFTER_MS / 60_000;

const isAwake = ({ isOnline, isShown }: Phone): boolean => isOnline && isShown;

const awake = (world: AppWorld): readonly Running[] =>
  runningPhones(world).filter(isAwake);

const UNSENT = sql<{ readonly waits_until: string | null }>`
  SELECT waits_until FROM sync_engine_mutations WHERE deleted_at IS NULL
`;

async function standingOf({ device, app }: Running): Promise<Standing> {
  const unsent = await app.engine.db.query(UNSENT);
  return {
    device,
    isConnected: app.link.isLive(),
    pending: unsent.length,
    mayWait: unsent.filter(({ waits_until }) => waits_until !== null).length,
  };
}

const standingsIn = (world: AppWorld): Promise<readonly Standing[]> =>
  Promise.all(awake(world).map(standingOf));

const isAtRest = ({ isConnected, pending, mayWait }: Standing): boolean =>
  isConnected && pending === mayWait;

export async function serverWorksInBackground(world: AppWorld): Promise<void> {
  const { stage, apps } = world;
  const { value } = await onStage(
    world,
    { stage, trouble: NO_TROUBLE },
    (service) => service.background()
  );
  apps.failures.push(...(value ?? []));
}

function hasServerChanged(world: AppWorld): boolean {
  const { memory, stage } = world;
  const before = memory.contents;
  lookAtServer(world);
  const changes = changesBetween(before, memory.contents);
  const after = memory.contents;
  return effectsIn({ changes, untilMs: nowOn(stage), after }).length > 0;
}

async function everythingArrives(world: AppWorld): Promise<void> {
  const { session } = world.stage;
  let quietRounds = 0;
  for (const pauseMs of PAUSES_MS) {
    await serverWorksInBackground(world);
    await session.advanceTime(pauseMs);
    const standings = await standingsIn(world);
    const isQuiet = !hasServerChanged(world) && standings.every(isAtRest);
    quietRounds = isQuiet ? quietRounds + 1 : 0;
    if (quietRounds === QUIET_ROUNDS) return;
  }
}

async function everybodyCatchesUp(world: AppWorld): Promise<void> {
  await everythingArrives(world);
  const standings = await standingsIn(world);
  if (standings.every(({ mayWait }) => mayWait === 0)) return;
  await world.stage.session.advanceTime(LONGEST_WAIT_MS);
  await everythingArrives(world);
}

function questionsOn({ device, screens }: Running): readonly Asked[] {
  const always = standingQuestionsOf(device.member).filter(
    ({ question }) => !questionNamed(question).isComputed
  );
  const open = [...screens.values()].map(({ asked }) => asked);
  return [
    ...new Map([...always, ...open].map((one) => [keyOf(one), one])).values(),
  ];
}

const rowsById = ({ disk }: Running): LocalRows =>
  new Map(
    [...rowsOn(disk)].map(([table, rows]) => [
      table,
      new Map(rows.map((row) => [String(row['id']), row])),
    ])
  );

async function lookAround(world: AppWorld): Promise<Checkpoint> {
  const { apps, stage, memory } = world;
  const standings = await standingsIn(world);
  const holdings = new Map(
    awake(world).map((phone) => [phone.device.name, rowsById(phone)])
  );
  const questions = awake(world).flatMap((phone) => {
    const rows = present(holdings.get(phone.device.name), 'rows of a phone');
    return questionsOn(phone).map((asked) => ({
      device: phone.device,
      asked,
      rows,
      state: phone.screens.get(keyOf(asked))?.value?.() ?? null,
    }));
  });
  const replies = await freshReplies(world, questions);
  return {
    atMs: nowOn(stage),
    contents: memory.contents,
    holdings: awake(world).map(({ device }) => ({
      device,
      rows: present(holdings.get(device.name), 'rows of a phone'),
    })),
    standings,
    errands: [...apps.errands],
    views: questions.map((question, index) => ({
      ...question,
      current: present(replies[index], 'a fresh answer'),
    })),
  };
}

function numbersKnownInMs({ apps, stage }: AppWorld): number {
  const { numbersUnreadAtMs } = apps.memory;
  return numbersUnreadAtMs === null
    ? 0
    : Math.max(0, numbersUnreadAtMs + NUMBERS_KNOWN_AFTER_MS - nowOn(stage));
}

function rightInMs(view: View, contents: Contents, world: AppWorld): number {
  if (wrongIn(view) === null) return 0;
  const { asked, device } = view;
  const unknownForMs = numbersKnownInMs(world);
  const isAskedLater = unknownForMs > 0 || !hearsOfEveryChange(asked, device);
  return Math.max(
    isAskedLater ? Math.max(ASKED_AGAIN_AFTER_MS, unknownForMs) : 0,
    showsOldNamesOnly(view, contents) ? (trustedForMs(asked) ?? 0) : 0
  );
}

const patienceWith = (
  { views, contents }: Checkpoint,
  world: AppWorld
): number =>
  Math.max(0, ...views.map((view) => rightInMs(view, contents, world)));

async function opensAgain(
  world: AppWorld,
  { device, asked }: View
): Promise<void> {
  const phone = phoneOf(world, device.name);
  const key = keyOf(asked);
  present(phone.screens.get(key), 'the page with an old name').leave();
  phone.screens.delete(key);
  await openScreen(world, phone, asked);
}

async function looksAgainIn(
  waitMs: number,
  { views, contents }: Checkpoint,
  world: AppWorld
): Promise<Checkpoint> {
  await world.stage.session.advanceTime(waitMs);
  for (const view of views)
    if (showsOldNamesOnly(view, contents)) await opensAgain(world, view);
  await everybodyCatchesUp(world);
  return lookAround(world);
}

export async function everybodyLooks(world: AppWorld): Promise<void> {
  await everybodyCatchesUp(world);
  let seen = await lookAround(world);
  for (let look = 1; look < LOOKS; look += 1) {
    const waitMs = patienceWith(seen, world);
    if (waitMs === 0) break;
    seen = await looksAgainIn(waitMs, seen, world);
  }
  world.apps.checkpoints.push(seen);
}
