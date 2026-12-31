import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useFeedback } from '@platform/ui-semantic-client/semantic-status';
import { useMyId } from '@product/auth-client/use-current-user';
import type { SpaceUpdate } from '@product/space-ui-client/visit';
import {
  type SpaceFeedItem,
  spaceFeedImportant,
} from '@product/spaces-shared/space-feed';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import { useSpaceFeedWords } from './use-space-feed-words';
import { useSpaceRoomStatusField } from './use-space-room-selector';

const SPACE_ACTIVITY_PILL_MS = 5_000;
const NAMES_EXPECTED_WITHIN_MS = 1_000;

export function spaceFeedItemIsMine(
  item: SpaceFeedItem,
  myId: string
): boolean {
  if (myId.length === 0) return false;
  const event = item.event;
  if (
    (event.kind === 'joined' ||
      event.kind === 'back' ||
      event.kind === 'left' ||
      event.kind === 'removed') &&
    event.personId === myId
  )
    return true;
  return item.actorId === myId;
}

function isArrivalOf(item: SpaceFeedItem, personId: string): boolean {
  return item.event.kind === 'joined' && item.event.personId === personId;
}

export function newestToTell(
  items: readonly SpaceFeedItem[],
  seen: number,
  myId: string
): SpaceFeedItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item === undefined || item.seq <= seen || isArrivalOf(item, myId))
      return null;
    if (spaceFeedImportant(item.event) && !spaceFeedItemIsMine(item, myId))
      return item;
  }
  return null;
}

export type ActivityReading = {
  readonly items: readonly SpaceFeedItem[];
  readonly synced: boolean;
  readonly me: string;
};

export function createActivityWatch(): (
  reading: ActivityReading
) => SpaceFeedItem | null {
  let seen: number | null = null;
  return ({ items, synced, me }) => {
    if (!synced) return null;
    const before = seen;
    seen = Math.max(seen ?? 0, items.at(-1)?.seq ?? 0);
    if (before === null) return null;
    const arrived = before > 0 || items.some((item) => isArrivalOf(item, me));
    return arrived ? newestToTell(items, before, me) : null;
  };
}

export function useSpaceActivity(
  items: Accessor<readonly SpaceFeedItem[]>,
  activityOpen: Accessor<boolean>
) {
  const timers = useTimers();
  const cue = useFeedback();
  const myId = useMyId();
  const synced = useSpaceRoomStatusField('isSynced');
  const [told, setTold] = createSignal<SpaceFeedItem | null>(null);
  const [namesOverdue, setNamesOverdue] = createSignal(false);
  const watch = createActivityWatch();
  let ending: readonly ReturnType<typeof timers.setTimeout>[] = [];
  const stopWaiting = (): void => {
    for (const timer of ending) timers.clearTimeout(timer);
    ending = [];
  };
  onCleanup(stopWaiting);
  createSteadyEffect(
    () => ({ items: items(), synced: synced(), me: myId() }),
    (reading) => {
      const next = watch(reading);
      if (next === null) return;
      if (next.event.kind === 'ended') cue('session-ended');
      stopWaiting();
      setTold(next);
      setNamesOverdue(false);
      ending = [
        timers.setTimeout(
          () => setNamesOverdue(true),
          NAMES_EXPECTED_WITHIN_MS
        ),
        timers.setTimeout(() => setTold(null), SPACE_ACTIVITY_PILL_MS),
      ];
    }
  );
  const describe = useSpaceFeedWords(() => {
    if (activityOpen()) return items();
    const current = told();
    return current === null ? [] : [current];
  });
  const activity = createMemo<SpaceUpdate | null>((said) => {
    const item = told();
    if (item === null) return null;
    const before = said?.id === item.id ? said : null;
    if (!namesOverdue() && !describe.knowsPeopleOf(item)) return before;
    const words = describe(item);
    if (before?.text === words.text) return before;
    return { id: item.id, text: words.text, event: words.event };
  });
  return { activity, describe };
}
