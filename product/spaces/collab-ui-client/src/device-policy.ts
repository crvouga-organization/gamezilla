import type { LayoutMode } from '@platform/ui-client/layout-props';

export function devicePlan(
  mode: LayoutMode,
  state: { showState: boolean; syncing: boolean; waiting: boolean }
) {
  const limited = mode === 'compact';
  return {
    status: limited && state.showState && !state.syncing ? 'notice' : 'toolbar',
    takeover: limited && state.waiting ? 'symbol' : 'label',
    syncOnly: limited && state.syncing,
  } as const;
}

export type DeviceControlProps = {
  readonly runsRoom?: boolean;
  readonly hostName?: string;
  readonly hostOffline?: boolean;
  readonly hostWaiting?: boolean;
  readonly checking?: boolean;
  readonly following: boolean;
  readonly controlReleased?: boolean;
  readonly multiDevice?: boolean;
  readonly online: boolean;
  readonly controllerAbsent?: boolean;
  readonly offlineGuests?: string;
  readonly pending?: boolean;
  readonly failed?: boolean;
  readonly onTakeControl: () => void;
  readonly onReleaseControl?: (() => void) | undefined;
};

export function waiting(state: DeviceControlProps) {
  return state.hostOffline === true || state.checking === true || !state.online;
}

export function syncing(state: DeviceControlProps) {
  return !!state.checking && !state.hostOffline;
}

export function disconnected(state: DeviceControlProps) {
  return state.hostOffline === true || (!state.checking && !state.online);
}
