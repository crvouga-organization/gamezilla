import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { RequestLeaveSpaceOptions } from './leave-space-modal-provider';
import type { RequestStopSpaceOptions } from './stop-space-modal-provider';
import { useSpaceCan } from './use-space-can';

export type SpaceEndOrLeaveButtonProps = {
  spaceId: string;
  target: string | undefined;
  /** Injected so this button can render inside portaled sheets. */
  requestStopSpace: (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ) => void;
  /** Injected so this button can render inside portaled sheets. */
  requestLeaveSpace: (
    spaceId: string,
    options?: RequestLeaveSpaceOptions
  ) => void;
};

/** Miniplayer control, presentational: Stop for the host, Leave for a guest. */
export function SpaceStopOrLeaveButtonView(props: {
  readonly canStop: boolean;
  readonly target: string | undefined;
  readonly onPress: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const name = () => {
    if (!props.target) return props.canStop ? t`Stop space` : t`Leave space`;
    return props.canStop ? t`Stop ${props.target}` : t`Leave ${props.target}`;
  };
  return (
    <Action
      scope="item"
      purpose="alternative"
      run={() => props.onPress()}
      name={name()}
      label={
        <Show when={props.canStop} fallback={<Trans>Leave</Trans>}>
          <Trans>Stop</Trans>
        </Show>
      }
    />
  );
}

/**
 * Miniplayer control: ends as host or leaves as guest. Requestors are injected
 * from above portal boundaries (portals lose context).
 */
export function SpaceStopOrLeaveButton(
  props: SpaceEndOrLeaveButtonProps
): JSX.Element {
  const canStopSpace = useSpaceCan(() => props.spaceId, PERMISSION.spacesStop);
  const onPress = (): void => {
    if (canStopSpace()) {
      props.requestStopSpace(props.spaceId);
      return;
    }
    props.requestLeaveSpace(props.spaceId);
  };

  return (
    <SpaceStopOrLeaveButtonView
      canStop={canStopSpace()}
      target={props.target}
      onPress={onPress}
    />
  );
}
