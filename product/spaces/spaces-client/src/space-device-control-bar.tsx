import {
  type DeviceControlProps,
  SessionControl,
} from '@product/collab-ui-client/session-control';
import type { JSX } from '@solidjs/web';
import { useSpaceDeviceControl } from './use-space-device-control';

function access(state: DeviceControlProps) {
  if (state.following || (state.runsRoom !== true && !state.online))
    return 'watch';
  if (state.hostOffline || (state.runsRoom !== true && state.checking))
    return 'suspended';
  return 'play';
}

/** Resolves play rights for this device while a host reconnects or control changes hands. */
export function SpaceControlSession(
  props: DeviceControlProps & { readonly children: JSX.Element }
) {
  return (
    <SessionControl device={props} access={access(props)}>
      {props.children}
    </SessionControl>
  );
}

export function SpaceDeviceControlProvider(props: {
  readonly runsRoom: boolean;
  readonly hostName: string;
  readonly hostOffline: boolean;
  readonly checking: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const control = useSpaceDeviceControl();
  return (
    <SpaceControlSession
      runsRoom={props.runsRoom}
      hostName={props.hostName}
      hostOffline={props.hostOffline}
      checking={
        !props.hostOffline &&
        control.network() &&
        (props.checking || !control.online())
      }
      following={control.following()}
      roomOpen={control.roomOpen()}
      online={control.online()}
      controllerAbsent={control.controllerAbsent()}
      hostWaiting={control.hostWaiting()}
      offlineGuests={control.offlineGuests()}
      pending={control.pending()}
      failed={control.failed()}
      onTakeControl={control.takeControl}
    >
      {props.children}
    </SpaceControlSession>
  );
}
