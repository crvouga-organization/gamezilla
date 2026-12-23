import {
  MarkQuiet,
  SpaceQuietRoomAttr,
} from '@product/spaces-shared/space-quiet';
import { Handles } from '@product/test-ids-shared/handles';
import { useTimers } from '@platform/clock-client/solid';
import { VisitActivity } from '@platform/space-ui-client/visit';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import { SpaceProbe } from './space-probe';
import { noteSpaceQuiet, registerSpaceQuiet } from './space-quiet-registry';
import { useSpaceRoomClientId } from './space-room-context';
import {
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

/**
 * Marks this device quiet after two minutes, and clears that when the person
 * does something, steps out, or the connection returns.
 */
export function SpaceQuietHost(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const clientId = useSpaceRoomClientId();
  const dispatch = useSpaceRoomDispatch();
  const quietMarks = useSpaceRoomSelector(SpaceQuietRoomAttr.quiet.from);
  const timers = useTimers();
  const engine = useSyncEngine();
  const pending: { current: ReturnType<typeof timers.setTimeout> | null } = {
    current: null,
  };

  const mark = (quiet: boolean): void => {
    const id = untrack(clientId);
    if (id === null || id.length === 0) return;
    noteSpaceQuiet(id, quiet);
    if ((untrack(quietMarks)[id] === true) === quiet) return;
    dispatch(MarkQuiet({ clientId: id, quiet }));
  };

  const arm = (): void => {
    if (pending.current !== null) timers.clearTimeout(pending.current);
    pending.current = timers.setTimeout(() => mark(true), QUIET_MS);
  };

  const poke = (): void => {
    mark(false);
    arm();
  };

  createEffect(clientId, (id) => {
    if (id === null || id.length === 0) return;
    arm();
    return registerSpaceQuiet(id, (quiet) => {
      if (quiet) mark(true);
      else poke();
    });
  });

  createEffect(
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
