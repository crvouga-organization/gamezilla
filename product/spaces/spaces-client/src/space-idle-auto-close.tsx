import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { RoomState } from '@platform/room-shared/types';
import { useMyId } from '@product/auth-client/use-current-user';
import type { HeldGame } from '@product/spaces-shared/game';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceActivityAttr } from '@product/spaces-shared/space-activity';
import {
  canAutoCloseIdleSpace,
  DEFAULT_IDLE_AUTO_CLOSE_MS,
  nextIdleAutoCloseAt,
} from '@product/spaces-shared/space-close-policy';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSignal, onCleanup } from 'solid-js';
import { useHeldGameReader } from './space-module-context';
import {
  type SpaceOpenRoomEntry,
  useSpaceOpenRoomEntries,
  useSpaceOpenRooms,
} from './space-open-rooms-store';
import { evaluateOpenRoomCloseRisk } from './use-space-close-risk';
import { useStopSpace } from './use-stop-space';

function latestActivityMs(state: RoomState, fallbackMs: number): number {
  const marks = Object.values(SpaceActivityAttr.activity.from(state));
  let latest = fallbackMs;
  for (const at of marks) {
    if (Number.isFinite(at) && at > latest) latest = at;
  }
  return latest;
}

function isHostedByViewer(
  entry: SpaceOpenRoomEntry,
  viewerId: string
): boolean {
  if (!viewerId) return false;
  return (
    SpaceMembersRoomAttr.hostMemberId.from(entry.room.state.read()) === viewerId
  );
}

function watchEntryActivity(
  spaceId: string,
  entry: SpaceOpenRoomEntry,
  deps: {
    readonly clockNow: () => number;
    readonly lastActivity: Map<string, number>;
    readonly bump: () => void;
  }
): readonly (() => void)[] {
  if (!deps.lastActivity.has(spaceId)) {
    deps.lastActivity.set(
      spaceId,
      latestActivityMs(entry.room.state.read(), deps.clockNow())
    );
  }
  let prevGame = GamesRoomAttr.selected.from(entry.room.state.read());
  let prevScreen = GamesRoomAttr.screen.from(entry.room.state.read());
  let prevActivity = JSON.stringify(
    SpaceActivityAttr.activity.from(entry.room.state.read())
  );
  return [
    entry.room.state.watch(() => {
      const state = entry.room.state.read();
      const nextGame = GamesRoomAttr.selected.from(state);
      const nextScreen = GamesRoomAttr.screen.from(state);
      const nextActivity = JSON.stringify(
        SpaceActivityAttr.activity.from(state)
      );
      if (
        nextGame !== prevGame ||
        nextScreen !== prevScreen ||
        nextActivity !== prevActivity
      ) {
        prevGame = nextGame;
        prevScreen = nextScreen;
        prevActivity = nextActivity;
        deps.lastActivity.set(spaceId, deps.clockNow());
      }
      deps.bump();
    }),
    entry.room.roster.watch(() => {
      deps.lastActivity.set(spaceId, deps.clockNow());
      deps.bump();
    }),
  ];
}

function checkIdleEntry(args: {
  readonly spaceId: string;
  readonly entry: SpaceOpenRoomEntry;
  readonly viewerId: string;
  readonly nowMs: number;
  readonly thresholdMs: number;
  readonly previewSubscribed: boolean;
  readonly lastActivityMs: number;
  readonly heldGameOf: (state: RoomState) => HeldGame | null;
  readonly closing: Set<string>;
  readonly closeSpace: (spaceId: string) => Promise<void> | void;
}): number | null {
  if (!args.entry.admitted || args.closing.has(args.spaceId)) return null;
  if (!isHostedByViewer(args.entry, args.viewerId)) return null;
  const risk = evaluateOpenRoomCloseRisk(args.entry, args.heldGameOf, {
    isHost: true,
    viewerId: args.viewerId,
  });
  const input = {
    risk,
    lastActivityMs: args.lastActivityMs,
    nowMs: args.nowMs,
    previewSubscribed: args.previewSubscribed,
    idleThresholdMs: args.thresholdMs,
  };
  if (canAutoCloseIdleSpace(input)) {
    args.closing.add(args.spaceId);
    void Promise.resolve(args.closeSpace(args.spaceId)).catch(() => {
      args.closing.delete(args.spaceId);
    });
    return null;
  }
  return nextIdleAutoCloseAt(input);
}

function useWatchIdleRooms(
  entries: ReturnType<typeof useSpaceOpenRoomEntries>,
  lastActivity: Map<string, number>,
  closing: Set<string>,
  bump: () => void
): void {
  const clock = useClock();
  createSteadyEffect(
    () => [...entries().entries()],
    (list) => {
      const activeIds = new Set(list.map(([id]) => id));
      for (const id of lastActivity.keys()) {
        if (!activeIds.has(id)) {
          lastActivity.delete(id);
          closing.delete(id);
        }
      }
      const stops = list.flatMap(([spaceId, entry]) =>
        watchEntryActivity(spaceId, entry, {
          clockNow: () => clock.now(),
          lastActivity,
          bump,
        })
      );
      return () => {
        for (const stop of stops) stop();
      };
    }
  );
}

function findNextIdleClose(args: {
  readonly entries: ReadonlyMap<string, SpaceOpenRoomEntry>;
  readonly previews: ReadonlySet<string>;
  readonly viewing: ReadonlySet<string>;
  readonly viewerId: string;
  readonly nowMs: number;
  readonly thresholdMs: number;
  readonly lastActivity: ReadonlyMap<string, number>;
  readonly heldGameOf: (state: RoomState) => HeldGame | null;
  readonly closing: Set<string>;
  readonly closeSpace: (spaceId: string) => Promise<void> | void;
}): number | null {
  let earliestNext: number | null = null;
  for (const [spaceId, entry] of args.entries) {
    const closeAt = checkIdleEntry({
      spaceId,
      entry,
      viewerId: args.viewerId,
      nowMs: args.nowMs,
      thresholdMs: args.thresholdMs,
      previewSubscribed:
        args.previews.has(spaceId) || args.viewing.has(spaceId),
      lastActivityMs: args.lastActivity.get(spaceId) ?? args.nowMs,
      heldGameOf: args.heldGameOf,
      closing: args.closing,
      closeSpace: args.closeSpace,
    });
    if (closeAt !== null && (earliestNext === null || closeAt < earliestNext)) {
      earliestNext = closeAt;
    }
  }
  return earliestNext;
}

export type SpaceIdleAutoCloseProps = {
  readonly idleThresholdMs?: number | undefined;
  readonly onAutoClose?:
    | ((spaceId: string) => Promise<void> | void)
    | undefined;
};

export function SpaceIdleAutoCloseManager(
  props: SpaceIdleAutoCloseProps = {}
): null {
  const clock = useClock();
  const timers = useTimers();
  const myId = useMyId();
  const rooms = useSpaceOpenRooms();
  const entries = useSpaceOpenRoomEntries();
  const heldGameReader = useHeldGameReader();
  const stopSpace = useStopSpace();
  const lastActivity = new Map<string, number>();
  const closing = new Set<string>();
  const [tick, setTick] = createSignal(0);
  const bump = (): void => {
    setTick((n) => n + 1);
  };
  useWatchIdleRooms(entries, lastActivity, closing, bump);

  let timer: ReturnType<typeof timers.setTimeout> | null = null;
  const clearTimer = (): void => {
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
  };
  onCleanup(clearTimer);

  createSteadyEffect(
    () => ({
      entries: entries(),
      previews: rooms.previewIds(),
      viewing: rooms.viewingIds(),
      viewerId: myId(),
      thresholdMs: props.idleThresholdMs ?? DEFAULT_IDLE_AUTO_CLOSE_MS,
      heldGameOf: heldGameReader(),
      closeSpace: props.onAutoClose ?? stopSpace,
      revision: tick(),
    }),
    ({
      entries: map,
      previews,
      viewing,
      viewerId,
      thresholdMs,
      heldGameOf,
      closeSpace,
    }) => {
      clearTimer();
      const nowMs = clock.now();
      const earliestNext = findNextIdleClose({
        entries: map,
        previews,
        viewing,
        viewerId,
        nowMs,
        thresholdMs,
        lastActivity,
        heldGameOf,
        closing,
        closeSpace,
      });
      if (earliestNext !== null) {
        timer = timers.setTimeout(
          () => {
            timer = null;
            bump();
          },
          Math.max(0, earliestNext - nowMs)
        );
      }
    }
  );

  return null;
}
