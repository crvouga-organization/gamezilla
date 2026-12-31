import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { VisitActivity } from '@product/space-ui-client/visit';
import {
  MarkQuiet,
  SpaceQuietRoomAttr,
} from '@product/spaces-shared/space-quiet';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import { SpaceProbe } from './space-probe';
import { noteSpaceQuiet, registerSpaceQuiet } from './space-quiet-registry';
import { useSpaceRoomClientId } from './space-room-context';
import {
  SPACE_ROOM_NAME,
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from './use-space-room-selector';

const QUIET_MS = 120_000;

const ClearQuietContext = createContext<Accessor<(() => void) | null>>(
  () => null
);

export function useClearSpaceQuiet(): () => void {
  const clear = useContext(ClearQuietContext);
  return () => clear()?.();
}

function useQuietTeller(): (quiet: boolean) => void {
  const clientId = useSpaceRoomClientId();
  const dispatch = useSpaceRoomDispatch();
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const quietMarks = useSpaceRoomSelector(SpaceQuietRoomAttr.quiet.from);
  const inCompany = createMemo(() => {
    const me = roster().find((actor) => actor.clientId === clientId())?.id;
    return me !== undefined && roster().some((actor) => actor.id !== me);
  });
  const here = { quiet: false };

  const tell = (): void => {
    const id = untrack(clientId);
    if (id === null || id.length === 0) return;
    const { quiet } = here;
    if ((untrack(quietMarks)[id] === true) === quiet) return;
    if (quiet && !untrack(inCompany)) return;
    dispatch(MarkQuiet({ clientId: id, quiet }));
  };

  createSteadyEffect(inCompany, (accompanied) => {
    if (accompanied) tell();
  });

  return (quiet) => {
    const id = untrack(clientId);
    if (id === null || id.length === 0) return;
    here.quiet = quiet;
    noteSpaceQuiet(id, quiet);
    tell();
  };
}

/**
 * Marks this device quiet after two minutes, and clears that when the person
 * does something, steps out, or the connection returns. The room only hears
 * of it once somebody else is there.
 */
export function SpaceQuietHost(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const clientId = useSpaceRoomClientId();
  const mark = useQuietTeller();
  const timers = useTimers();
  const engine = useSyncEngine();
  const pending: { current: ReturnType<typeof timers.setTimeout> | null } = {
    current: null,
  };

  const arm = (): void => {
    if (pending.current !== null) timers.clearTimeout(pending.current);
    pending.current = timers.setTimeout(() => mark(true), QUIET_MS);
  };

  const poke = (): void => {
    mark(false);
    arm();
  };

  createSteadyEffect(clientId, (id) => {
    if (id === null || id.length === 0) return;
    arm();
    return registerSpaceQuiet(id, (quiet) => {
      if (quiet) mark(true);
      else poke();
    });
  });

  createSteadyEffect(
    () => engine.status().online,
    (online, wasOnline) => {
      if (online && wasOnline === false) poke();
    }
  );

  onCleanup(() => {
    if (pending.current !== null) timers.clearTimeout(pending.current);
    mark(false);
  });

  return (
    <ClearQuietContext value={() => poke}>
      <VisitActivity active={poke}>
        <SpaceProbe testId={Handles.spaceQuietClient}>
          {clientId() ?? ''}
        </SpaceProbe>
        {props.children}
      </VisitActivity>
    </ClearQuietContext>
  );
}
