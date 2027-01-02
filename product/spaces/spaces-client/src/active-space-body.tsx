import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { AfterOpening } from '@product/space-ui-client/visit';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { GamesMainMenu } from './games-main-menu';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceStartedHere } from './space-admissions-in-flight';
import {
  type SpaceOpenRoomEntry,
  useSpaceOpenRoomEntry,
} from './space-open-rooms-store';
import { SpaceScreenChromeProvider } from './space-screen-chrome';
import { SpaceScreenFrame } from './space-screen-frame';
import type { SpaceSessionUiValue } from './space-session-ui-context';
import { SpaceSessionUiProvider } from './space-session-ui-context';
import { spaceStageLoading } from './space-stage-loading';
import { useAnnounceJoinedOnSync } from './use-announce-joined-on-sync';
import { useNoteSpaceActivity } from './use-note-space-activity';
import { type StoredBrowse, useStoredBrowse } from './use-offline-game-browse';
import { useSpaceCan } from './use-space-can';
import { SpaceQuietHost } from './use-space-device-quiet';
import { useSpaceHostConnection } from './use-space-host-connection';
import { useSpaceRoomStatusField } from './use-space-room-selector';

export type ActiveSpaceBodyProps = {
  spaceId: string;
  live: boolean;
  onRequestStop: () => void;
  onRequestLeave: () => void;
  onPressHome: () => void;
};

function spaceSessionUi(props: ActiveSpaceBodyProps): SpaceSessionUiValue {
  return {
    get spaceId() {
      return props.spaceId;
    },
    get onRequestStop() {
      return () => props.onRequestStop();
    },
    get onRequestLeave() {
      return () => props.onRequestLeave();
    },
    get onPressHome() {
      return () => props.onPressHome();
    },
  };
}

function ActiveSpaceEffects(props: { spaceId: string }): JSX.Element {
  useAnnounceJoinedOnSync(() => props.spaceId);
  useNoteSpaceActivity();
  return null;
}

export const HOST_SYNC_GRACE_MS = 5_000;

function useHostLocalReady(args: {
  readonly spaceId: () => string;
  readonly waiting: () => boolean;
  readonly synced: () => boolean;
}): () => boolean {
  const runsRoom = useSpaceCan(args.spaceId, PERMISSION.spacesRunRoom);
  const timers = useTimers();
  const [readyFor, setReadyFor] = createSignal<string | null>(null);
  createSteadyEffect(args.synced, (synced) => {
    if (synced) setReadyFor(null);
  });
  createSteadyEffect(
    () => (runsRoom() && args.waiting() ? args.spaceId() : null),
    (id) => {
      if (id === null) return;
      const timer = timers.setTimeout(() => {
        setReadyFor(id);
      }, HOST_SYNC_GRACE_MS);
      return () => timers.clearTimeout(timer);
    }
  );
  return () => runsRoom() && readyFor() === args.spaceId();
}

function useSpaceOnline(spaceId: string): () => boolean {
  const engine = useSyncEngine();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  return () =>
    reachesServer(engine.status()) &&
    !(localSoloSpaces?.isLocal(spaceId) ?? false);
}

function useSpaceStageStatus(
  props: ActiveSpaceBodyProps,
  browse: StoredBrowse
): () => 'loading' | 'ready' {
  const online = useSpaceOnline(props.spaceId);
  const entry = useSpaceOpenRoomEntry(() => props.spaceId);
  const hasSyncedState = useSpaceRoomStatusField('hasSyncedState');
  const isSynced = useSpaceRoomStatusField('isSynced');
  const startedHere = useSpaceStartedHere(
    () => props.spaceId,
    () => entry()?.room
  );
  const [shownRoom, setShownRoom] = createSignal<
    SpaceOpenRoomEntry['room'] | null
  >(null);
  const roomHydrated = (): boolean => {
    const current = entry();
    return current !== null && current.admitted;
  };
  const roomCurrent = (): boolean => {
    const current = entry();
    return (
      current !== null &&
      (isViewingSpaceClient(current.clientId) ||
        isSynced() ||
        shownRoom() === current.room)
    );
  };
  const hostLocalReady = useHostLocalReady({
    spaceId: () => props.spaceId,
    synced: hasSyncedState,
    waiting: () =>
      props.live &&
      roomHydrated() &&
      browse.ready() &&
      online() &&
      !startedHere() &&
      (!hasSyncedState() || !roomCurrent()),
  });
  const status = (): 'loading' | 'ready' => {
    const loading = spaceStageLoading({
      live: props.live,
      roomHydrated: roomHydrated(),
      roomCurrent: roomCurrent(),
      online: online(),
      hasSyncedState: hasSyncedState(),
      startedHere: startedHere(),
      browseReady: browse.ready(),
      hostLocalReady: hostLocalReady(),
    });
    return loading ? 'loading' : 'ready';
  };
  createSteadyEffect(
    () => (status() === 'ready' ? (entry()?.room ?? null) : null),
    (room) => {
      if (room !== null) setShownRoom(() => room);
    }
  );
  return status;
}

/**
 * Body of a space session: the space's chrome and frame around the games
 * main menu. Session UI is provided via {@link SpaceSessionUiProvider}; room
 * state uses registry hooks under {@link SpaceRoomProvider}.
 *
 * The same body shows the space while it is still being found out (`live`
 * false: the frame's loading stage) and once the viewer's session is open
 * (`live` true), so the rows around the stage never unmount between the two.
 */
export function ActiveSpaceBody(props: ActiveSpaceBodyProps): JSX.Element {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  useLiveSocket(
    'shared-space',
    () =>
      localSoloSpaces === null ||
      (localSoloSpaces.ready() && !localSoloSpaces.isLocal(props.spaceId))
  );
  const connection = useSpaceHostConnection();
  const engine = useSyncEngine();
  const browse = useStoredBrowse();
  const sessionUi = spaceSessionUi(props);
  const status = useSpaceStageStatus(props, browse);
  const hostOffline = (): boolean =>
    props.live && connection() === 'host-offline' && engine.status().online;

  return (
    <SpaceSessionUiProvider value={sessionUi}>
      <Show when={props.live}>
        <ActiveSpaceEffects spaceId={props.spaceId} />
      </Show>
      <SpaceQuietHost>
        <SpaceScreenChromeProvider
          status={status()}
          hostOffline={hostOffline()}
          checkingHost={connection() === 'loading'}
        >
          <AfterOpening>
            <SpaceScreenFrame arriving={!props.live}>
              <GamesMainMenu browse={browse} />
            </SpaceScreenFrame>
          </AfterOpening>
        </SpaceScreenChromeProvider>
      </SpaceQuietHost>
    </SpaceSessionUiProvider>
  );
}
