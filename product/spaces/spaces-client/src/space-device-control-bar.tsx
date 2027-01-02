import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type DeviceControlProps,
  SessionControl,
} from '@product/collab-ui-client/session-control';
import type { JSX } from '@solidjs/web';
import { useQuickMatchVisit } from './quick-match-visit';
import { useSpaceRoomSessionId } from './space-room-context';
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
  const visit = useQuickMatchVisit();
  const spaceId = useSpaceRoomSessionId();
  createSteadyEffect(
    () =>
      control.online() && control.following() ? visit?.target(spaceId()) : null,
    (match) => {
      if (match) visit?.drop(match);
    }
  );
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
      controlReleased={control.controlReleased()}
      multiDevice={control.multiDevice()}
      online={control.online()}
      controllerAbsent={control.controllerAbsent()}
      hostWaiting={control.hostWaiting()}
      offlineGuests={control.offlineGuests()}
      pending={control.pending()}
      failed={control.failed()}
      onTakeControl={control.takeControl}
      onReleaseControl={control.releaseControl}
    >
      {props.children}
    </SpaceControlSession>
  );
}
