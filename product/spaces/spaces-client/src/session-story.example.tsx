import {
  type SpaceStoryViewpoint,
  spaceStoryViewpointWith,
} from '@product/space-ui-client/testing/examples/space-story-viewpoint';
import type { SpaceUpdate } from '@product/space-ui-client/visit';
import type { JSX } from '@solidjs/web';
import { merge } from 'solid-js';
import { SpaceControlSession } from './space-device-control-bar';
import { SpaceHomeScreenView } from './space-home-screen-view';
import {
  StorySpaceFrame,
  storyViewerPeople,
} from './space-screen-chrome-story.example';
import { AVERY, LAUNCHER_GAMES } from './spaces-story.example';

export type SessionArgs = Omit<
  Parameters<typeof SpaceControlSession>[0],
  'children'
>;

function sessionViewpoint(
  args: SessionArgs & { readonly singleDevice?: boolean }
): SpaceStoryViewpoint {
  return spaceStoryViewpointWith(args.runsRoom === true ? 'host' : 'guest', {
    following: args.following,
    online: args.online,
    hostOffline: !!args.hostOffline,
    multipleDevices: !args.singleDevice && !args.controllerAbsent,
  });
}

export function SessionStory(input: {
  session: SessionArgs;
  activity?: SpaceUpdate;
  singleDevice?: boolean;
  following?: boolean;
  hostOffline?: boolean;
  checking?: boolean;
  controllerAbsent?: boolean;
  onTakeControl?: SessionArgs['onTakeControl'];
  stage?: JSX.Element;
}) {
  const args = merge(() => input.session, input);
  const viewpoint = () => sessionViewpoint(args);
  const people = () =>
    storyViewerPeople(viewpoint()).filter((person) => {
      if (!args.online || args.hostOffline)
        return viewpoint().seat === 'host' && person.host;
      return !args.offlineGuests?.includes(person.name);
    });
  return (
    <SpaceControlSession
      online={args.online}
      failed={args.failed === true}
      pending={args.pending === true}
      runsRoom={args.runsRoom === true}
      hostOffline={args.hostOffline === true}
      hostWaiting={args.hostWaiting === true}
      checking={args.checking === true}
      following={args.following}
      controllerAbsent={args.controllerAbsent === true}
      offlineGuests={args.offlineGuests ?? ''}
      onTakeControl={args.onTakeControl}
      hostName={AVERY.name}
    >
      <StorySpaceFrame
        viewpoint={viewpoint()}
        people={people()}
        activity={args.activity}
        controllerAbsent={args.controllerAbsent === true}
      >
        {input.stage ?? (
          <SpaceHomeScreenView
            games={LAUNCHER_GAMES}
            offline={!args.online}
            can={viewpoint().can}
            onSelectGame={() => undefined}
          />
        )}
      </StorySpaceFrame>
    </SpaceControlSession>
  );
}
