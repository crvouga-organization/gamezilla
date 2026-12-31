import { createSteadyEffect } from '@platform/clock-client/steady';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import { booleanKvCodec } from '@platform/kv-shared/kv-state-codec';
import { defineContext } from '@platform/solid-context-client/define-context';
import { ResumePlace } from '@platform/ui-semantic-client/semantic-collection';
import { usePathname } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';

const LIVE_SPACES_ROW_KEY = asKeyword('spaces.prefs/had-live-spaces');
const LIVE_SPACES_VALUE_ATTR = asKeyword('spaces.prefs/value');
const LIVE_SPACES_CODEC = booleanKvCodec(LIVE_SPACES_VALUE_ATTR);

type DockReservation = {
  readonly hasLiveSpace: () => boolean;
  readonly expectsPill: () => boolean;
  readonly reportLiveSpaces: (count: number) => void;
};

const DockReservationContext = defineContext<DockReservation>(
  'SpaceDockReservation'
);

export function SpaceDockReservationProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [hadLiveSpaces, setHadLiveSpaces] = createKvState<boolean>({
    key: LIVE_SPACES_ROW_KEY,
    default: false,
    codec: LIVE_SPACES_CODEC,
  });
  const [liveSpaces, setLiveSpaces] = createSignal<boolean | undefined>(
    undefined
  );
  createSteadyEffect(
    () => {
      const live = liveSpaces();
      return live === hadLiveSpaces() ? undefined : live;
    },
    (changed) => {
      if (changed !== undefined) setHadLiveSpaces(changed);
    }
  );
  const value: DockReservation = {
    hasLiveSpace: () => liveSpaces() === true,
    expectsPill: () => liveSpaces() ?? hadLiveSpaces(),
    reportLiveSpaces: (count) => setLiveSpaces(count > 0),
  };
  return (
    <DockReservationContext.Provider value={value}>
      {props.children}
    </DockReservationContext.Provider>
  );
}

export function useReportLiveSpaces(): (count: number) => void {
  const reservation = DockReservationContext.useOptional();
  return (count) => reservation?.reportLiveSpaces(count);
}

export function SpaceDockPlace(): JSX.Element {
  const pathname = usePathname();
  const reservation = DockReservationContext.useOptional();
  const onSpacesHome = (): boolean => pathname() === '/';
  const occupiedSinceMount = createMemo<boolean>(
    (held) =>
      (!onSpacesHome() && reservation?.hasLiveSpace() === true) || held === true
  );
  return (
    <ResumePlace
      expected={
        !onSpacesHome() &&
        (occupiedSinceMount() || reservation?.expectsPill() === true)
      }
    />
  );
}
