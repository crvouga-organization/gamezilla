import { present } from '@platform/assert-shared/present';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Row, Trace } from '@product/command-contents-harness/database';
import { plain } from '@product/command-contents-harness/database';
import {
  hearLists,
  numbersIn,
} from '@product/command-contents-harness/numbered-lists';
import type { Device } from '@product/command-contents-harness/people';
import { READERS } from '@product/command-contents-harness/people';
import type {
  Answer,
  Kept,
  Phone,
} from '@product/command-contents-harness/phones';
import {
  catchUp,
  keptOn,
  openPhone,
} from '@product/command-contents-harness/phones';
import { oneOf } from '@product/product-server-harness/arguments';
import { post, tokenOf } from '@product/product-server-harness/requests';
import { nowOn, onStage } from '@product/product-server-harness/stage';
import { SESSION_LASTS_MS } from '@product/product-server-harness/starting-point';
import { onThePhone } from '@product/product-server-harness/surroundings';
import type { CommandInvariant } from './cases';
import { atEveryMoment, firstOf, inTheEnd } from './cases';
import type { Moment } from './moments';
import { signInAt } from './personal-data';
import type { SignIn, World } from './world';
import { deviceNamed, signInOf } from './world';

async function phoneOf(world: World, name: string): Promise<Phone> {
  const { parts, phones, point, stage } = world;
  const known = phones.get(name);
  if (known !== undefined) return known;
  const phone = await openPhone(
    onThePhone(parts.app),
    present(point.phones.get(name), `the lists kept on the device of ${name}`)
  );
  phones.set(name, phone);
  stage.session.onDispose(() => phone.fromBookmarks.db.disconnect());
  stage.session.onDispose(() => phone.inFull.db.disconnect());
  return phone;
}

async function lastingSignIn(
  world: World,
  device: Device
): Promise<SignIn | null> {
  const signIn = signInOf(world, device);
  const now = nowOn(world.stage);
  if (signIn === null || now < signIn.atMs + SESSION_LASTS_MS) return signIn;
  await signInAt(world, device.person, now);
  return signInOf(world, device);
}

async function opensApp(world: World, name: string): Promise<Answer> {
  const { parts, phones, stage, unannounced } = world;
  const device = deviceNamed(world, name);
  const signIn = await lastingSignIn(world, device);
  const token = signIn === null ? null : tokenOf(device.person, signIn.session);
  const phone = await phoneOf(world, name);
  const ask = async (queries: JsonValue): Promise<Answer> => {
    const { value } = await onStage(
      world,
      { stage, trouble: NO_TROUBLE },
      (service) =>
        service.ask(post('/query', { id: device.id, token }, queries))
    );
    return present(value, 'an answer to the open app');
  };
  const answer = await catchUp(phone, device, {
    now: () => nowOn(stage),
    ask,
  });
  if (answer.status !== 200) return answer;
  const { heard, hidden } = await hearLists({
    app: onThePhone(parts.app),
    db: phone.inFull.db,
    actorId: device.member,
    heard: phone.heard,
    ask,
    numberOf: numbersIn(stage.place.database),
  });
  phones.set(name, { ...phone, heard });
  unannounced.push(...hidden);
  return answer;
}

const isHere = ({ gone, offline }: World, device: Device): boolean =>
  !gone.has(device.person) && !offline.has(device.name);

export const opensTheApp = defineAction<World, [string]>({
  name: 'opensTheApp',
  weight: 12,
  sample: () => (rng) => [
    present(READERS[Math.floor(rng.next() * READERS.length)], 'a reader'),
  ],
  act: async (world, name) => {
    if (isHere(world, deviceNamed(world, name))) await opensApp(world, name);
  },
});

const isLive = (table: string, row: Row): boolean => {
  if (row['deleted_at'] !== null) return false;
  return table !== 'spaces' || row['stopped_at'] === null;
};

const OLD_NAMES_MAY_STAY = 'profile';

const withoutTimeOfArrival = ({ updated_at: _, ...row }: Row): string =>
  plain(row);

function sameRow(table: string, one: Row, other: Row): boolean {
  if (withoutTimeOfArrival(one) === withoutTimeOfArrival(other)) return true;
  return (
    table === OLD_NAMES_MAY_STAY && isLive(table, one) && isLive(table, other)
  );
}

const MATCHES = /^chess_/;

function isNeeded(table: string, row: Row, kept: Kept): boolean {
  if (MATCHES.test(table)) return true;
  if (table === 'spaces') return isLive(table, row);
  if (table === 'spaces_users') {
    const space = kept.get('spaces')?.get(String(row['space_id']));
    return isLive(table, row) && space !== undefined && isLive('spaces', space);
  }
  const id = String(row['id']);
  return [...(kept.get('chess_multiplayer_games')?.values() ?? [])].some(
    (game) =>
      [
        game['white_id'],
        game['black_id'],
        game['red_id'],
        game['blue_id'],
      ].includes(id)
  );
}

export function differencesOn(
  name: string,
  { fromBookmarks, inFull }: Awaited<ReturnType<typeof keptOn>>
): readonly Trace[] {
  return [...inFull].flatMap(([table, rows]) => {
    const kept = fromBookmarks.get(table) ?? new Map<string, Row>();
    const different = [...rows].filter(([id, row]) => {
      const held = kept.get(id);
      return held === undefined
        ? isNeeded(table, row, inFull)
        : !sameRow(table, held, row);
    });
    const extra = [...kept].filter(([id]) => !rows.has(id));
    return [
      ...different.map(([id, row]) => ({
        place: table,
        text: `${name} holds ${plain(kept.get(id) ?? null)} instead of ${plain(row)}`,
      })),
      ...extra.map(([, row]) => ({
        place: table,
        text: `only the bookmarked copy of ${name} holds ${plain(row)}`,
      })),
    ];
  });
}

const whatWasAsked = ({ moments }: World): string =>
  moments
    .flatMap(({ reactions }) => reactions)
    .flatMap(({ delivery }) => delivery.envelopes)
    .map(({ name, args }) => `${name} ${args}`)
    .join('\n');

function readersCompared(world: World): ReadonlySet<string> {
  const { gone, phones, point } = world;
  const here = READERS.filter(
    (name) => !gone.has(deviceNamed({ point }, name).person)
  );
  return new Set([
    oneOf(createRng(whatWasAsked(world)), here),
    ...here.filter((name) => phones.has(name)),
  ]);
}

export async function unlikeListsReadInFull(
  world: World
): Promise<readonly Trace[]> {
  const found: Trace[] = [];
  for (const name of readersCompared(world)) {
    const { status, text } = await opensApp(world, name);
    if (status === 200)
      found.push(
        ...differencesOn(name, await keptOn(await phoneOf(world, name)))
      );
    else found.push({ place: 'the answer', text: `${name} heard ${text}` });
  }
  return found;
}

const KEPT_LISTS: CommandInvariant = {
  id: 'commands.bookmarks-miss-nothing',
  domain: 'persistence',
  timing: 'settled',
  needs: ['virtualTime'],
  contract:
    'A phone that asks only for what is new since its bookmark ends with the same matches and live spaces as a phone that asks for everything each time.',
  guarantee: 'eventual',
  scope:
    'every match, every live space and everybody in them, except a new name of an earlier opponent',
  severity: 'high',
  evidence: 'the first entry that differs',
  basis:
    'platform/sync-engine/sync-engine-harness/tests/errands-bookmarks.model.test.ts',
  trust: 'proven',
  ...inTheEnd('a bookmark missed something', ({ memory }) => {
    const [first] = memory.ending.lists;
    return first === undefined
      ? null
      : {
          place: first.place,
          text: memory.ending.lists.map(({ text }) => text).join('\n'),
        };
  }),
};

const ANNOUNCED_CHANGES: CommandInvariant = {
  id: 'commands.every-change-moves-a-number',
  domain: 'persistence',
  timing: 'settled',
  needs: ['virtualTime'],
  contract:
    'As long as the server calls a list of somebody unchanged, it holds nothing that this person has not heard before.',
  guarantee: 'safety',
  scope:
    'every list that the app opens with and that is asked for only after its number moved, except a new name of an earlier opponent',
  severity: 'critical',
  evidence: 'the entries that changed without a number',
  basis: 'product/app-shell/app-shell-shared/tests/owner-queries.test.ts',
  trust: 'proven',
  ...inTheEnd('a change moved no number', ({ unannounced }) =>
    firstOf(unannounced)
  ),
};

function isToldAtOnce(
  { trouble, struck, askedAgain, reactions, goneAfter }: Moment,
  topic: string
): boolean {
  if (trouble !== 'worker stops' || !struck) return true;
  return (
    askedAgain &&
    reactions.some(
      ({ delivery: { device } }) =>
        topic === ownerTopic(device.member) && !goneAfter.has(device.person)
    )
  );
}

const HEARD_NUMBERS: CommandInvariant = {
  id: 'commands.every-number-is-announced',
  domain: 'persistence',
  timing: 'step',
  needs: ['virtualTime'],
  contract:
    'Once a save has its answer, everybody whose number it raised was told a number at least as high, whatever went wrong on the way. When the worker stopped, this holds for the person whose device had to send the save again, unless that person is gone. Everybody else finds the change at the next look.',
  guarantee: 'recovery',
  scope: 'every save and every background round',
  severity: 'high',
  evidence: 'the topics, their numbers and what was announced',
  basis: 'platform/sync-engine/sync-engine-server/tests/repeated-saves.test.ts',
  trust: 'proven',
  ...atEveryMoment('a change was announced to nobody', (moment) =>
    firstOf(moment.unheard.filter(({ topic }) => isToldAtOnce(moment, topic)))
  ),
};

export const KEPT_LIST_INVARIANTS = [
  KEPT_LISTS,
  ANNOUNCED_CHANGES,
  HEARD_NUMBERS,
];
