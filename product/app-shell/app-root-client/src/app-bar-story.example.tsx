import { Application } from '@platform/ui-semantic-client/semantic-page';
import type { JSX } from '@solidjs/web';
import { STORY_SIGNED_IN_IDENTITY } from './account-face-story.example';
import { AppBarView, type AppBarViewProps } from './app-bar-view';
import { AppHeaderGlobalMenuView } from './app-header-global-menu-view';
import {
  StoryAppStatus,
  storyConnectivityStatus,
} from './app-status-story.example';
import type { ConnectionCause } from './connection-cause';

export function renderBar(
  args: AppBarViewProps,
  cause: ConnectionCause = 'connected',
  activity?: () => JSX.Element
) {
  return (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      status={<StoryAppStatus cause={cause} />}
      notifications={null}
      account={
        <AppHeaderGlobalMenuView
          identity={STORY_SIGNED_IN_IDENTITY}
          connectivity={storyConnectivityStatus(cause)}
          onNavigate={() => undefined}
        />
      }
    >
      {activity?.()}
    </Application>
  );
}
