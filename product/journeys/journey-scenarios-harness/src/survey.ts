import { present } from '@platform/assert-shared/present';
import { readFinishedGamesLost } from '@product/game-session-harness/finished-games-lost';
import type { GameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { deviceControlStatus } from '@product/spaces-harness/space-device-control-ui';
import { presencePeople } from '@product/spaces-harness/space-device-reads';
import type { SpaceScreen } from '@product/spaces-harness/space-screen-read';
import { spaceScreenOf } from '@product/spaces-harness/space-screen-read';
import { stopOffered } from '@product/spaces-harness/space-stopping-ui-reads';
import { SPACE_WAIT_MS } from '@product/spaces-harness/space-ui';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import { leaveStoppedSpace } from '@product/test-world-harness/driver-gestures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  accountIdOf,
  deviceMemberIdOf,
  serverKnowsDeviceAs,
  unmetGuestOn,
} from '@product/test-world-harness/identity';
import { nodeText, visible } from '@product/test-world-harness/observations';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { openAccountScreen } from '@product/test-world-harness/sign-in-method-actions';
import type { Device, Holder, Person } from './cast';
import { DEVICES, GUEST, PEOPLE } from './cast';
import { perform } from './commands';
import { clearTheScreen } from './errands';
import type { SpaceFacts, TieFacts } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { worldOf } from './journey-world';
import type { GameState } from './playable-games';
import { movesIn, stageOf } from './playable-games';
import type { TieSeen, TieShown } from './standing-rules';
import { tieShownTo } from './standing-rules';

const PROFILE_WAIT_MS = 10_000;
const LOOKS_BEFORE_SURE = 10;

export const LOBBY = '/';

export type SpaceView = {
  readonly link: string;
  readonly screen: SpaceScreen;
  readonly known: readonly string[];
  readonly count: number | null;
  readonly mayStop: boolean;
  readonly control: string | null;
  readonly game: GameSessionScreen | null;
};

type TieView = {
  readonly other: Person;
  readonly shown: TieShown | 'nothing';
};

type NameShown = {
  readonly person: Person;
  readonly as: 'a friend' | 'a request' | 'a space' | 'a username';
};

export type DeviceView = {
  readonly device: Device;
  readonly memberId: string | null;
  readonly knownAs: string | null;
  readonly unmetGuest: string | null;
  readonly connected: boolean;
  readonly space: SpaceView | null;
  readonly wayBackLedTo: string | null;
  readonly holder: Holder | 'someone else';
  readonly ties: readonly TieView[];
  readonly namesShown: readonly NameShown[];
};

export type Survey = {
  readonly views: readonly DeviceView[];
  readonly gamesLost: readonly string[];
};

export function tiesSeen(
  { pair }: TieFacts,
  views: readonly DeviceView[]
): readonly TieSeen[] {
  return views.flatMap(({ device, holder, ties }) => {
    const index = pair.findIndex((person) => person === holder);
    if (index < 0) return [];
    const other = pair[index === 0 ? 1 : 0];
    return ties
      .filter((tie) => tie.other === other)
      .map(({ shown }) => ({
        device,
        shown,
        allowed: (tie) => tieShownTo(tie, index === 0 ? 'first' : 'second'),
      }));
  });
}

export function isInside({ screen }: SpaceView): boolean {
  return screen === 'space' || screen === 'viewingPresence';
}

export type Visit = { readonly view: DeviceView; readonly space: SpaceView };

export function visitsTo(
  { link }: Pick<SpaceFacts, 'link'>,
  views: readonly DeviceView[]
): readonly Visit[] {
  return views.flatMap((view) =>
    view.space !== null && view.space.link === link && isInside(view.space)
      ? [{ view, space: view.space }]
      : []
  );
}

export function movesOn({ game }: SpaceView): string {
  return (game?.current?.moves ?? []).map(({ uci }) => uci).join(' ');
}

export function gameFits(
  state: GameState,
  line: readonly string[],
  space: SpaceView
): boolean {
  const current = space.game?.current ?? null;
  if (current === null) return stageOf(state) !== 'playing';
  if (movesOn(space) !== line.slice(0, movesIn(state)).join(' ')) return false;
  switch (stageOf(state)) {
    case 'playing':
      return current.status === 'active';
    case 'cancelled':
      return current.status === 'cancelled';
    case 'first won':
      return (
        current.status === 'completed' &&
        current.outcome.startsWith('white wins')
      );
    case 'second won':
      return (
        current.status === 'completed' &&
        current.outcome.startsWith('black wins')
      );
  }
}

export function hasGame({ game }: SpaceView): boolean {
  return (game?.current ?? null) !== null;
}

export function isOver({ game }: SpaceView): boolean {
  const status = game?.current?.status;
  return status === 'completed' || status === 'cancelled';
}

export function boardOf(space: SpaceView): string {
  const current = space.game?.current ?? null;
  if (current === null) return 'no game';
  const { status, outcome, turn } = current;
  return `${status} ${outcome} ${turn} [${movesOn(space)}]`;
}

const ONLY_THE_HOST_IS_HERE = /\bInvite\b/;

async function readCount(
  s: ProductHarness,
  device: Device
): Promise<number | null> {
  const people = await nodeText(s, device, [Handles.spaceMembersButton]);
  const count = /\d+/.exec(people ?? '')?.[0];
  if (count !== undefined) return Number(count);
  return ONLY_THE_HOST_IS_HERE.test(people ?? '') ? 1 : null;
}

async function readSpace(
  s: ProductHarness,
  device: Device
): Promise<SpaceView | null> {
  const link = await shownSpaceLink(s, device);
  if (link === null) return null;
  return {
    link,
    screen: await spaceScreenOf(s, device),
    known: await presencePeople(s, device),
    count: await readCount(s, device),
    mayStop: await stopOffered(s, device),
    control: await deviceControlStatus(s, device),
    game: await readGameSessionScreen(s, device),
  };
}

async function readHolder(
  s: ProductHarness,
  device: Device
): Promise<DeviceView['holder']> {
  const ui = await actorUi(s, device);
  await openAccountScreen(s, ui);
  const offersSignIn = await ui.get(Handles.accountSignIn).isVisible();
  await perform(backToTabs, s, device);
  if (offersSignIn) return GUEST;
  await ui.get(Handles.tabProfile).tap();
  const name = ui.get(Handles.profileDisplayUsername);
  await name.expect.visible();
  const shown = (await name.text())?.trim() ?? '';
  return (
    PEOPLE.find((person) => shown === `@${actorUsername(s, person)}`) ??
    'someone else'
  );
}

function marksOf(
  s: ProductHarness,
  other: Person
): readonly (readonly [handle: string, shown: TieShown])[] {
  const name = actorUsername(s, other);
  return [
    [Handles.friendStatusFriends(name), 'friends'],
    [Handles.friendCancel(name), 'asked'],
    [Handles.friendConfirm(name), 'was asked'],
    [Handles.friendUnblock(name), 'blocked'],
    [Handles.friendAdd(name), 'may ask'],
    ['friend-profile-unavailable', 'hidden'],
  ];
}

async function readTie(
  s: ProductHarness,
  device: Device,
  other: Person
): Promise<TieView> {
  const known = await accountIdOf(s, other);
  const id = present(known, `the account of ${other}`);
  await present(s.actors.get(device), device).openLink(`/profile/user/${id}`);
  const marks = marksOf(s, other);
  const looks = { withoutAnyChoice: 0 };
  const givesUpAt = s.harness.clock.now() + PROFILE_WAIT_MS;
  const shown = await pollUntil<TieView['shown']>(
    s,
    async () => {
      for (const [handle, meaning] of marks)
        if (await visible(s, device, [handle])) return meaning;
      if (await visible(s, device, [Handles.friendUserUsername]))
        looks.withoutAnyChoice += 1;
      if (looks.withoutAnyChoice > LOOKS_BEFORE_SURE) return 'hidden';
      return s.harness.clock.now() >= givesUpAt ? 'nothing' : null;
    },
    {
      maxMs: 2 * PROFILE_WAIT_MS,
      description: `${other}'s profile on ${device}`,
      actor: device,
    }
  );
  return { other, shown };
}

function namesOn(s: ProductHarness, page: string): readonly NameShown[] {
  return PEOPLE.flatMap((person): readonly NameShown[] => {
    const name = actorUsername(s, person);
    const marks: readonly (readonly [string, NameShown['as']])[] = [
      [Handles.friendsListRow(name), 'a friend'],
      [Handles.notificationsFriendRequestCard(name), 'a request'],
      [Handles.spaceCard(name), 'a space'],
      [`@${name}`, 'a username'],
    ];
    return marks
      .filter(([mark]) => page.includes(mark))
      .map(([, as]) => ({ person, as }));
  });
}

async function readNames(
  s: ProductHarness,
  device: Device
): Promise<readonly NameShown[]> {
  const ui = await actorUi(s, device);
  await perform(backToTabs, s, device);
  const pages: string[] = [];
  for (const tab of [
    Handles.tabNotifications,
    Handles.tabProfile,
    Handles.tabSpaces,
  ]) {
    await ui.get(tab).tap();
    await s.session.waitForIdle();
    pages.push((await ui.snapshotHtml()) ?? '');
  }
  return namesOn(s, pages.join('\n'));
}

async function readTies(
  s: ProductHarness,
  { model }: JourneyWorld,
  device: Device,
  holder: DeviceView['holder']
): Promise<readonly TieView[]> {
  if (holder === GUEST || holder === 'someone else') return [];
  const ties: TieView[] = [];
  for (const other of PEOPLE)
    if (other !== holder && model.accounts.has(other))
      ties.push(await readTie(s, device, other));
  await perform(backToTabs, s, device);
  return ties;
}

async function takeTheWayBack(
  s: ProductHarness,
  device: Device
): Promise<string | null> {
  const ui = await actorUi(s, device);
  if (!(await leaveStoppedSpace(ui, SPACE_WAIT_MS))) return null;
  const { currentPath, openLink } = present(s.actors.get(device), device);
  const path = await currentPath();
  if (path !== LOBBY) await openLink(LOBBY);
  return path;
}

async function readDevice(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device,
  space: SpaceView | null
): Promise<DeviceView> {
  await clearTheScreen(s, device);
  const wayBackLedTo = await takeTheWayBack(s, device);
  await perform(backToTabs, s, device);
  const connected = !(await visible(s, device, [
    Handles.statusConnectionMissing,
  ]));
  const holder = await readHolder(s, device);
  const cameBefore = world.model.devices[device].earlier.size > 0;
  return {
    device,
    memberId: await deviceMemberIdOf(s, device),
    knownAs: await serverKnowsDeviceAs(s, device),
    unmetGuest: await unmetGuestOn(s, device),
    connected,
    space,
    wayBackLedTo,
    holder,
    ties: await readTies(s, world, device, holder),
    namesShown:
      holder === GUEST && cameBefore ? await readNames(s, device) : [],
  };
}

export async function lookAround(s: ProductHarness): Promise<Survey> {
  const world = worldOf(s);
  const used = DEVICES.filter(
    (device) => world.model.devices[device].app === 'open'
  );
  const spaces = new Map<Device, SpaceView | null>();
  for (const device of used) {
    await actorUi(s, device);
    spaces.set(device, await readSpace(s, device));
  }
  const views: DeviceView[] = [];
  for (const device of used)
    views.push(await readDevice(s, world, device, spaces.get(device) ?? null));
  return { views, gamesLost: await readFinishedGamesLost(s) };
}
