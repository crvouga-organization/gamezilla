import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type SpaceScreenChrome,
  SpaceSessionStatusProvider,
} from '../../src/space-shell/index';
import { SPACE_EXAMPLE_HOST_NAME } from './space-example-people';
import type { SpaceStoryViewpoint } from './space-story-viewpoint';

function spaceStoryNeedsSession(viewpoint: SpaceStoryViewpoint): boolean {
  return viewpoint.multipleDevices || viewpoint.readOnly || !viewpoint.online;
}

export function SpaceStoryViewpointSession(props: {
  viewpoint: SpaceStoryViewpoint;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={spaceStoryNeedsSession(props.viewpoint)}
      fallback={props.children}
    >
      <SpaceSessionStatusProvider
        following={props.viewpoint.following}
        paused={props.viewpoint.paused}
        readOnly={props.viewpoint.readOnly}
        content={
          <Show
            when={
              props.viewpoint.hostOffline &&
              props.viewpoint.online &&
              !props.viewpoint.runsRoom
            }
          >
            <Alert cause="offline" dataSet={{ testid: 'space-host-offline' }}>
              {`Host ${SPACE_EXAMPLE_HOST_NAME} is offline. Reconnecting automatically.`}
            </Alert>
          </Show>
        }
      >
        {props.children}
      </SpaceSessionStatusProvider>
    </Show>
  );
}

export function SpaceExampleFrame(props: {
  viewpoint: SpaceStoryViewpoint;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div
      class="box h-dvh min-h-0 overflow-hidden"
      data-space-viewpoint={props.viewpoint.id}
      {...dataAttrs({ component: 'ExampleRoot' })}
    >
      <SpaceStoryViewpointSession viewpoint={props.viewpoint}>
        {props.children}
      </SpaceStoryViewpointSession>
    </div>
  );
}

export type SpaceExampleSpies = {
  onBack: () => void;
  onMembers: () => void;
  onSettings: () => void;
  onMinimize: () => void;
  onLeave: () => void;
  onStop: () => void;
  onPersonAction: (personId: string, action: string) => void;
};

export function spaceExampleChrome(
  spies: SpaceExampleSpies & { viewpoint: SpaceStoryViewpoint }
): SpaceScreenChrome {
  return {
    spaceName: 'bob’s space',
    onBack: spies.onBack,
    onMembers: spies.onMembers,
    onSettings: spies.onSettings,
    onLeave: spies.viewpoint.seat === 'guest' ? spies.onLeave : undefined,
    onStop: spies.viewpoint.runsRoom ? spies.onStop : undefined,
    onMinimize: spies.onMinimize,
    onPersonAction: spies.onPersonAction,
  };
}
