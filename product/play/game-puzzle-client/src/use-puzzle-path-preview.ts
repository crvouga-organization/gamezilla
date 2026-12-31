import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useMyId } from '@product/auth-client/use-current-user';
import type { PuzzlePackPlayerProps } from '@product/puzzle-draft-client/puzzle-packs-client';
import { useSpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from '@product/spaces-client/space-room-context';
import {
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import {
  PreviewPuzzlePath,
  SpaceDeviceControlAttr,
} from '@product/spaces-shared/space-device-control';
import { createMemo, createSignal, onCleanup, untrack } from 'solid-js';

const UPDATE_INTERVAL_MS = 50;
const KEEP_ALIVE_MS = 1000;
const PREVIEW_LEASE_MS = 3000;

type Preview = ReturnType<typeof PreviewPuzzlePath>['payload'];
type Scope = Pick<Preview, 'attemptId' | 'positionId'>;
type Room = {
  readonly live: {
    readonly send: (
      message: ReturnType<typeof PreviewPuzzlePath>
    ) => string | null;
    readonly on: (
      tag: typeof PreviewPuzzlePath,
      receive: (payload: Preview) => void
    ) => () => void;
  };
};

function samePosition(a: Scope, b: Scope): boolean {
  return a.attemptId === b.attemptId && a.positionId === b.positionId;
}

type Timers = ReturnType<typeof useTimers>;
type ShowPath = NonNullable<PuzzlePackPlayerProps['pathPreview']>['show'];

type Target = {
  readonly room: Room | undefined;
  readonly scope: Scope;
  readonly following: boolean;
};
type SharingPort = Target & {
  readonly turn: symbol;
  readonly show: ShowPath;
};

function samePort(port: SharingPort, next: Target): boolean {
  return (
    port.following === next.following &&
    samePosition(port.scope, next.scope) &&
    (port.room === undefined ||
      next.room === undefined ||
      port.room === next.room)
  );
}

function createSharingPort(
  target: () => Target,
  send: ShowPath
): () => SharingPort {
  const open =
    (turn: symbol): ShowPath =>
    (read) => {
      if (untrack(port).turn === turn) send(read);
    };
  const port = createMemo<SharingPort>((previous) => {
    const next = target();
    if (!previous || !samePort(previous, next)) {
      const turn = Symbol('path sharing');
      return { ...next, turn, show: open(turn) };
    }
    return { ...previous, room: next.room ?? previous.room };
  });
  return port;
}

function createPreviewSender(room: Room, scope: Scope, timers: Timers) {
  let staged: (() => string) | undefined;
  let sent: Preview | undefined;
  let scheduled: ReturnType<typeof timers.setTimeout> | undefined;
  let heartbeat: ReturnType<typeof timers.setInterval> | undefined;
  let closed = false;

  function clear(notify = true) {
    if (scheduled !== undefined) timers.clearTimeout(scheduled);
    if (heartbeat !== undefined) timers.clearInterval(heartbeat);
    scheduled = undefined;
    heartbeat = undefined;
    staged = undefined;
    if (sent && notify)
      room.live.send(PreviewPuzzlePath({ ...scope, action: null }));
    sent = undefined;
  }

  function keepAlive() {
    if (sent) room.live.send(PreviewPuzzlePath(sent));
  }

  function publish() {
    scheduled = undefined;
    const read = staged;
    staged = undefined;
    if (!read) return;
    sent = { ...scope, action: read() };
    keepAlive();
    heartbeat ??= timers.setInterval(keepAlive, KEEP_ALIVE_MS);
  }

  const show: ShowPath = (read) => {
    if (closed) return;
    if (read === null) return clear();
    staged = read;
    scheduled ??= timers.setTimeout(publish, UPDATE_INTERVAL_MS);
  };
  return {
    room,
    show,
    dispose: (notify: boolean) => {
      closed = true;
      clear(notify);
    },
  };
}

function receivePaths(
  room: Room,
  scope: Scope,
  timers: Timers,
  show: (action: string | null) => void
) {
  let expiry: ReturnType<typeof timers.setTimeout> | undefined;
  let closed = false;
  const stop = room.live.on(PreviewPuzzlePath, (preview) => {
    if (closed || !samePosition(preview, scope)) return;
    if (expiry !== undefined) timers.clearTimeout(expiry);
    show(preview.action);
    if (preview.action !== null)
      expiry = timers.setTimeout(() => show(null), PREVIEW_LEASE_MS);
  });
  return () => {
    closed = true;
    stop();
    if (expiry !== undefined) timers.clearTimeout(expiry);
  };
}

export function usePuzzlePathPreview(
  scope: () => Scope
): NonNullable<PuzzlePackPlayerProps['pathPreview']> {
  const me = useMyId();
  const clientId = useSpaceRoomClientId();
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  const synced = useSpaceRoomStatusField('isSynced');
  const connected = useSpaceRoomStatusField('isConnected');
  const following = createMemo(() => {
    const controller = controls()[me()];
    return controller !== undefined && controller.clientId !== clientId();
  });
  const room = () => (connected() && synced() ? entry()?.room : undefined);
  return createPuzzlePathPreview(room, following, scope);
}

export function createPuzzlePathPreview(
  room: () => Room | undefined,
  following: () => boolean,
  scope: () => Scope
): NonNullable<PuzzlePackPlayerProps['pathPreview']> {
  const timers = useTimers();
  const target = createMemo<Target>(
    () => ({ room: room(), scope: scope(), following: following() }),
    {
      equals: (a, b) =>
        a.room === b.room &&
        a.following === b.following &&
        samePosition(a.scope, b.scope),
    }
  );
  const sender = createMemo(() => {
    const current = target();
    return current.room && !current.following
      ? createPreviewSender(current.room, current.scope, timers)
      : undefined;
  });
  const port = createSharingPort(target, (read) => untrack(sender)?.show(read));
  let active: ReturnType<typeof createPreviewSender> | undefined;
  createSteadyEffect(sender, (next) => {
    active?.dispose(active.room === next?.room);
    active = next;
  });
  onCleanup(() => active?.dispose(true));
  const [remote, setRemote] = createSignal<{
    target: ReturnType<typeof target>;
    action: string;
  } | null>(null);
  createSteadyEffect(target, (current) => {
    setRemote(null);
    if (!current.room || !current.following) return undefined;
    return receivePaths(current.room, current.scope, timers, (action) => {
      setRemote(action === null ? null : { target: current, action });
    });
  });
  return {
    get action() {
      const value = remote();
      return value?.target === target() ? value.action : null;
    },
    get show() {
      return port().show;
    },
  };
}
