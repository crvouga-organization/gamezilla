import {
  SPACE_STORY_VIEWPOINT_GLOBAL,
  spaceStoryViewpoint,
  spaceStoryViewpointId,
} from '@product/space-ui-client/testing/examples/space-story-viewpoint';
import { fn } from 'storybook/test';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { StorySpaceViewpoint } from './space-screen-chrome-story.example';
import { LAUNCHER_MODES } from './spaces-story.example';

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
          modes={LAUNCHER_MODES}
          can={viewpoint.can}
          onSelectMode={fn()}
        />
      </StorySpaceViewpoint>
      <Story />
    </>
  );
});
