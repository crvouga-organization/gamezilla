import type { Message } from '@platform/message-shared/message';
import type { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import type {
  LogEntry,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import {
  ContentAttemptCleared,
  ContentAttemptPublished,
} from '@product/game-puzzle-shared/content-trail-selection';
import type { SpaceDeviceControl } from '@product/spaces-device-shared/space-device-state';
import { SpaceDeviceControlChanged } from '@product/spaces-device-shared/space-device-state';
import { GameScreenShown, GameSelected } from '@product/spaces-shared/games';
import {
  isSpaceDevicePassiveCommand,
  SpaceDeviceCommand,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import {
  SpaceEnded,
  SpaceRenamed,
} from '@product/spaces-shared/space-log-messages';
import {
  SpaceAwayChanged,
  SpaceHostObserved,
  SpaceMembersRoomAttr,
  SpaceSeatJoined,
  SpaceSeatLeft,
} from '@product/spaces-shared/space-members-messages';
import { HOST } from './space-people';
import type { SpaceArrival } from './space-traffic';

export type SpaceRule =
  | 'members-only'
  | 'host-leads'
  | 'one-device-acts'
  | 'one-handoff-wins'
  | 'admitted-only'
  | 'service-decides'
  | 'host-stays';

const LED_BY_THE_HOST: ReadonlySet<string> = new Set([
  ContentAttemptCleared.type,
  ContentAttemptPublished.type,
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

type Controls = Map<string, SpaceDeviceControl>;
type Before = { readonly room: RoomState; readonly controls: Controls };

function followControl(controls: Controls, event: Message): void {
  if (SpaceDeviceControlChanged.is(event)) {
    const { memberId, clientId, token } = event.payload;
    controls.set(memberId, { clientId, token });
  }
  if (SpaceSeatLeft.is(event)) controls.delete(event.payload.memberId);
}

function actsFromTheControllingDevice(
  control: SpaceDeviceControl | undefined,
  payload: Message
): boolean {
  if (isSpaceDevicePassiveCommand(payload) || UseSpaceDevice.is(payload))
    return true;
  return (
    SpaceDeviceCommand.is(payload) &&
    control?.clientId === payload.payload.clientId &&
    control.token === payload.payload.token
  );
}

function takesOverWhatItSaw(
  control: SpaceDeviceControl | undefined,
  payload: Message
): boolean {
  return (
    !UseSpaceDevice.is(payload) ||
    payload.payload.expectedToken === (control?.token ?? null)
  );
}

function rulesBroken(
  { room, controls }: Before,
  event: Message,
  author: SpaceArrival
): readonly SpaceRule[] {
  const seated = SpaceMembersRoomAttr.seats.from(room)[author.person];
  const control = controls.get(author.person);
  const broken: SpaceRule[] = [];
  if (seated === undefined && author.place === null)
    broken.push('members-only');
  if (LED_BY_THE_HOST.has(event.type) && author.person !== HOST)
    broken.push('host-leads');
  if (DECIDED_BY_THE_SERVICE.has(event.type)) broken.push('service-decides');
  if (!actsFromTheControllingDevice(control, author.payload))
    broken.push('one-device-acts');
  if (!takesOverWhatItSaw(control, author.payload))
    broken.push('one-handoff-wins');
  if (!author.admitted) broken.push('admitted-only');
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
  const audited = {
    room: module.initial(),
    controls: new Map<string, SpaceDeviceControl>(),
    count: 0,
  };
  const judge = (
    { seq, event }: LogEntry,
    author: SpaceArrival | undefined
  ): void => {
    if (author !== undefined)
      for (const rule of rulesBroken(audited, event, author))
        if (!broken.has(rule))
          broken.set(
            rule,
            `${author.person} wrote ${event.type} at ${String(seq)}`
          );
    audited.room = module.reduce(audited.room, event);
    followControl(audited.controls, event);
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
