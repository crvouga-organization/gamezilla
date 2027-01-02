import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { useSpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceRoomStatusField } from '@product/spaces-client/use-space-room-selector';
import { PreviewBoardTarget } from '@product/spaces-shared/board-target-preview';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';

const UPDATE_INTERVAL_MS = 60;
const KEEP_ALIVE_MS = 1200;
const PREVIEW_LEASE_MS = 3200;

type Payload = ReturnType<typeof PreviewBoardTarget>['payload'];
type Room = {
  readonly live: {
    readonly send: (
      message: ReturnType<typeof PreviewBoardTarget>
    ) => string | null;
    readonly on: (
      tag: typeof PreviewBoardTarget,
      receive: (payload: Payload) => void
    ) => () => void;
  };
};

type Timers = NonNullable<ReturnType<typeof useOptionalTimers>>;

export type BoardTargetPreviewSource = {
  readonly gameId: string | null;
  readonly mySide: GameSide | null;
  readonly turn: GameSide | null;
  readonly active: boolean;
  readonly canSend: boolean;
};

type RemoteAim = {
  readonly gameId: string;
  readonly side: GameSide;
  readonly target: string;
};

function createTargetSender(
  room: Room,
  gameId: string,
  side: GameSide,
  timers: Timers
) {
  let staged: string | null | undefined;
  let sent: string | null = null;
  let scheduled: ReturnType<typeof timers.setTimeout> | undefined;
  let heartbeat: ReturnType<typeof timers.setInterval> | undefined;
  let closed = false;

  function clear(notify = true) {
    if (scheduled !== undefined) timers.clearTimeout(scheduled);
    if (heartbeat !== undefined) timers.clearInterval(heartbeat);
    scheduled = undefined;
    heartbeat = undefined;
    staged = undefined;
    if (sent !== null && notify)
      room.live.send(PreviewBoardTarget({ gameId, side, target: null }));
    sent = null;
  }

  function keepAlive() {
    if (sent !== null)
      room.live.send(PreviewBoardTarget({ gameId, side, target: sent }));
  }

  function publish() {
    scheduled = undefined;
    const next = staged;
    staged = undefined;
    if (next === undefined || next === sent) return;
    sent = next;
    room.live.send(PreviewBoardTarget({ gameId, side, target: sent }));
    if (sent !== null) {
      heartbeat ??= timers.setInterval(keepAlive, KEEP_ALIVE_MS);
    } else if (heartbeat !== undefined) {
      timers.clearInterval(heartbeat);
      heartbeat = undefined;
    }
  }

  return {
    room,
    show: (target: string | null) => {
      if (closed) return;
      if (target === null) {
        clear(true);
        return;
      }
      staged = target;
      scheduled ??= timers.setTimeout(publish, UPDATE_INTERVAL_MS);
    },
    dispose: (notify: boolean) => {
      closed = true;
      clear(notify);
    },
  };
}

function subscribeTargetPreview(
  room: Room,
  scope: { readonly gameId: string; readonly turn: GameSide },
  timers: Timers,
  setRemote: (next: RemoteAim | null) => void
) {
  let expiry: ReturnType<typeof timers.setTimeout> | undefined;
  let closed = false;
  const stop = room.live.on(PreviewBoardTarget, (preview) => {
    if (
      closed ||
      preview.gameId !== scope.gameId ||
      preview.side !== scope.turn
    )
      return;
    if (expiry !== undefined) timers.clearTimeout(expiry);
    if (preview.target === null) {
      setRemote(null);
      return;
    }
    setRemote({
      gameId: scope.gameId,
      side: scope.turn,
      target: preview.target,
    });
    expiry = timers.setTimeout(() => setRemote(null), PREVIEW_LEASE_MS);
  });
  return () => {
    closed = true;
    stop();
    if (expiry !== undefined) timers.clearTimeout(expiry);
  };
}

export function createBoardTargetPreview(
  room: Accessor<Room | undefined>,
  source: Accessor<BoardTargetPreviewSource>
): {
  readonly opponentAim: Accessor<string | null>;
  readonly onAimPreview: (target: string | null) => void;
} {
  const timers = useOptionalTimers();
  const sender = createMemo(() => {
    const current = source();
    const open = room();
    if (
      !timers ||
      !open ||
      !current.active ||
      !current.canSend ||
      current.gameId === null ||
      current.mySide === null ||
      current.turn !== current.mySide
    )
      return undefined;
    return createTargetSender(open, current.gameId, current.mySide, timers);
  });

  let activeSender: ReturnType<typeof createTargetSender> | undefined;
  createSteadyEffect(sender, (next) => {
    activeSender?.dispose(activeSender.room === next?.room);
    activeSender = next;
  });
  onCleanup(() => activeSender?.dispose(true));

  const [remote, setRemote] = createSignal<RemoteAim | null>(null);
  createSteadyEffect(
    () => ({ room: room(), ...source() }),
    (current) => {
      setRemote(null);
      if (
        !timers ||
        !current.room ||
        !current.active ||
        current.gameId === null ||
        current.turn === null ||
        current.turn === current.mySide
      )
        return undefined;
      return subscribeTargetPreview(
        current.room,
        { gameId: current.gameId, turn: current.turn },
        timers,
        setRemote
      );
    }
  );

  const opponentAim = createMemo(() => {
    const current = source();
    const seen = remote();
    if (
      !current.active ||
      seen === null ||
      seen.gameId !== current.gameId ||
      seen.side !== current.turn ||
      seen.side === current.mySide
    )
      return null;
    return seen.target;
  });

  return {
    opponentAim,
    onAimPreview: (target: string | null) => {
      untrack(sender)?.show(target);
    },
  };
}

export function useBoardTargetPreview(
  source: Accessor<BoardTargetPreviewSource>
) {
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const synced = useSpaceRoomStatusField('isSynced');
  const connected = useSpaceRoomStatusField('isConnected');
  const room = () => (connected() && synced() ? entry()?.room : undefined);
  return createBoardTargetPreview(room, source);
}
