import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { booleanKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { defineContext } from '@pkgs/solid-context-client-ts/define-context';
import { ResumePlace } from '@pkgs/ui-semantic-client-ts/semantic-collection';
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
  const [liveSpaces, setLiveSpaces] = createSignal<number | undefined>(
    undefined
  );
  const value: DockReservation = {
    hasLiveSpace: () => (liveSpaces() ?? 0) > 0,
    expectsPill: () => hadLiveSpaces() && liveSpaces() !== 0,
    reportLiveSpaces: (count) => {
      setLiveSpaces(count);
      if (count > 0 !== hadLiveSpaces()) setHadLiveSpaces(count > 0);
    },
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
  const reservation = DockReservationContext.useOptional();
  const occupiedSinceMount = createMemo<boolean>(
    (held) => reservation?.hasLiveSpace() === true || held === true
  );
  return (
    <ResumePlace
      expected={occupiedSinceMount() || reservation?.expectsPill() === true}
    />
  );
}
