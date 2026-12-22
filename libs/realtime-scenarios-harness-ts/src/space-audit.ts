import { GameScreenShown, GameSelected } from '@libs/spaces-shared-ts/games';
import {
  isSpaceDevicePassiveCommand,
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@libs/spaces-shared-ts/space-device-control';
import {
  SpaceEnded,
  SpaceRenamed,
} from '@libs/spaces-shared-ts/space-log-messages';
import {
  SpaceAwayChanged,
  SpaceHostObserved,
  SpaceMembersRoomAttr,
  SpaceSeatJoined,
  SpaceSeatLeft,
} from '@libs/spaces-shared-ts/space-members-messages';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type {
  LogEntry,
  RoomModule,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import { HOST } from './space-people';
import type { SpaceArrival } from './space-traffic';

export type SpaceRule =
  | 'members-only'
  | 'host-leads'
  | 'one-device-acts'
  | 'service-decides'
  | 'host-stays';

const LED_BY_THE_HOST: ReadonlySet<string> = new Set([
  GameSelected.type,
  GameScreenShown.type,
  SpaceRenamed.type,
]);
const DECIDED_BY_THE_SERVICE: ReadonlySet<string> = new Set([
  SpaceSeatJoined.type,
  SpaceSeatLeft.type,
  SpaceEnded.type,
  SpaceHostObserved.type,
  SpaceAwayChanged.type,
]);

function actsFromTheControllingDevice(
  before: RoomState,
  { person, payload }: Pick<SpaceArrival, 'person' | 'payload'>
): boolean {
  if (isSpaceDevicePassiveCommand(payload) || UseSpaceDevice.is(payload))
    return true;
  const control = SpaceDeviceControlAttr.controls.from(before)[person];
  return (
    SpaceDeviceCommand.is(payload) &&
    control?.clientId === payload.payload.clientId &&
    control.token === payload.payload.token
  );
}

function rulesBroken(
  before: RoomState,
  event: Message,
  author: SpaceArrival
): readonly SpaceRule[] {
  const seated = SpaceMembersRoomAttr.seats.from(before)[author.person];
  const broken: SpaceRule[] = [];
  if (seated === undefined && author.place === null)
    broken.push('members-only');
  if (LED_BY_THE_HOST.has(event.type) && author.person !== HOST)
    broken.push('host-leads');
  if (DECIDED_BY_THE_SERVICE.has(event.type)) broken.push('service-decides');
  if (!actsFromTheControllingDevice(before, author))
    broken.push('one-device-acts');
  return broken;
}

function authorsBySeq(
  storage: InMemoryRoomStorage,
  topic: string,
  authorOf: (commandId: string) => SpaceArrival | null
): ReadonlyMap<number, SpaceArrival> {
  const authors = new Map<number, SpaceArrival>();
  const { dedup } = storage.exportTopic(topic) ?? {};
  for (const [commandId, outcome] of Object.entries(dedup ?? {})) {
    const author = authorOf(commandId);
    if (author === null || outcome.kind !== 'committed') continue;
    for (const { seq } of outcome.entries) authors.set(seq, author);
  }
  return authors;
}

export type SpaceAudit = {
  readonly brokenBy: (rule: SpaceRule) => string | null;
};

export function createSpaceAudit(args: {
  readonly module: RoomModule<RoomState, Message, Message, string>;
  readonly storage: InMemoryRoomStorage;
  readonly topic: string;
  readonly authorOf: (commandId: string) => SpaceArrival | null;
}): SpaceAudit {
  const { module, storage, topic, authorOf } = args;
  const broken = new Map<SpaceRule, string>();
  const audited = { room: module.initial(), count: 0 };
  const judge = (
    { seq, event }: LogEntry,
    author: SpaceArrival | undefined
  ): void => {
    if (author !== undefined)
      for (const rule of rulesBroken(audited.room, event, author))
        if (!broken.has(rule))
          broken.set(
            rule,
            `${author.person} wrote ${event.type} at ${String(seq)}`
          );
    audited.room = module.reduce(audited.room, event);
    const host = SpaceMembersRoomAttr.hostMemberId.from(audited.room);
    if (host !== null && host !== HOST && !broken.has('host-stays'))
      broken.set('host-stays', `${host} hosts at ${String(seq)}`);
  };
  const catchUp = (): void => {
    const entries = storage.snapshotTopic(topic)?.entries ?? [];
    if (entries.length === audited.count) return;
    const authors = authorsBySeq(storage, topic, authorOf);
    for (const entry of entries.slice(audited.count))
      judge(entry, authors.get(entry.seq));
    audited.count = entries.length;
  };
  return {
    brokenBy: (rule) => {
      catchUp();
      return broken.get(rule) ?? null;
    },
  };
}
