import {
  SPACE_STORY_VIEWPOINT_GLOBAL,
  spaceStoryViewpoint,
  spaceStoryViewpointId,
} from '@platform/space-ui-client/testing/examples/space-story-viewpoint';
import { fn } from 'storybook/test';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { StorySpaceViewpoint } from './space-screen-chrome-story.example';
import { LAUNCHER_GAMES } from './spaces-story.example';

export const withSpaceScreenBehind = createJSXDecorator((Story, context) => {
  const viewpoint = spaceStoryViewpoint(
    spaceStoryViewpointId(
      context.parameters['spaceBehind'] ??
        context.globals[SPACE_STORY_VIEWPOINT_GLOBAL]
    )
  );
  return (
    <>
      <StorySpaceViewpoint viewpoint={viewpoint}>
        <SpaceHomeScreenView
          games={LAUNCHER_GAMES}
          can={viewpoint.can}
          onSelectGame={fn()}
        />
      </StorySpaceViewpoint>
      <Story />
    </>
  );
});
