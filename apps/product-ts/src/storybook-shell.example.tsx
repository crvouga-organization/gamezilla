import { STORY_SIGNED_IN_IDENTITY } from '@libs/app-root-client-ts/account-face-story.example';
import { AppBarView } from '@libs/app-root-client-ts/app-bar-view';
import { AppHeaderGlobalMenuView } from '@libs/app-root-client-ts/app-header-global-menu-view';
import {
  StoryAppStatus,
  storyConnectionCause,
  storyConnectivityStatus,
} from '@libs/app-root-client-ts/app-status-story.example';
import { AppTabBarView } from '@libs/app-root-client-ts/app-tab-bar-view';
import { STORY_APP_TABS } from '@libs/app-root-client-ts/app-tabs-story.example';
import { StorySpaceBarDestinations } from '@libs/app-root-client-ts/space-bar-destinations.example';
import {
  StorySpaceFrame,
  StorySpaceSession,
  type StoryViewpoint,
  storyViewpointOf,
} from '@libs/spaces-client-ts/space-screen-chrome-story.example';
import { SpacesScreenView } from '@libs/spaces-client-ts/spaces-screen-view';
import { LOBBY_SPACES } from '@libs/spaces-client-ts/spaces-story.example';
import { Resume } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Application } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch, untrack } from 'solid-js';
import { FORCE_REMOUNT } from 'storybook/internal/core-events';
import { addons } from 'storybook/preview-api';
import { fn } from 'storybook/test';
import { type StoryRoute, storyRoute } from './storybook-route';

const STORY_UNREAD_NOTIFICATIONS = 3;

function MinimizedLobby(props: {
  readonly title: string;
  readonly onOpen: () => void;
}): JSX.Element {
  return (
    <Section purpose="workspace">
      <Section purpose="workspace">
        <SpacesScreenView
          status="ready"
          hostedCount={2}
          spaces={LOBBY_SPACES}
          onStartSpace={fn(() => Promise.resolve())}
          onOpenSpace={fn()}
        />
      </Section>
      <AppTabBarView
        tabs={STORY_APP_TABS}
        pathname="/"
        onSelect={fn()}
        ongoing={
          <Resume
            title={props.title}
            detail="your turn"
            label={`Return to ${props.title}, your turn`}
            testId="space-miniplayer"
            open={props.onOpen}
          />
        }
      />
    </Section>
  );
}

function MinimizableSpace(props: {
  readonly viewpoint: StoryViewpoint;
  readonly title: string | undefined;
  readonly storyId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const [minimized, setMinimized] = createSignal(false);
  return (
    <Show
      when={!minimized()}
      fallback={
        <MinimizedLobby
          title={props.title ?? 'Chess'}
          onOpen={() =>
            addons.getChannel().emit(FORCE_REMOUNT, { storyId: props.storyId })
          }
        />
      }
    >
      <StorySpaceFrame
        viewpoint={props.viewpoint}
        title={props.title}
        onMinimize={() => setMinimized(true)}
      >
        {props.children}
      </StorySpaceFrame>
    </Show>
  );
}

function RouteBody(props: {
  readonly viewpoint: StoryViewpoint;
  readonly route: StoryRoute;
  readonly storyId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Switch
      fallback={
        <Section purpose="workspace">
          <Section purpose="workspace">{props.children}</Section>
          <Show when={props.route.tab}>
            <AppTabBarView
              tabs={STORY_APP_TABS}
              pathname={props.route.pathname}
              onSelect={fn()}
            />
          </Show>
        </Section>
      }
    >
      <Match when={props.route.spaceBody === 'shell'}>
        <MinimizableSpace
          viewpoint={props.viewpoint}
          title={props.route.spaceTitle}
          storyId={props.storyId}
        >
          {props.children}
        </MinimizableSpace>
      </Match>
      <Match when={props.route.spaceBody === 'story'}>{props.children}</Match>
    </Switch>
  );
}

export function StoryProductShell(props: {
  readonly spaceViewpoint?: unknown;
  readonly story: () => JSX.Element;
  readonly id: string;
  readonly route?: StoryRoute;
  readonly args?: unknown;
  readonly table?: unknown;
}): JSX.Element {
  const cause = untrack(() => storyConnectionCause(props.args, props.table));
  const admin = untrack(
    () =>
      props.id.startsWith('screens-admin-') ||
      props.id.startsWith('screens-puzzles-import')
  );
  const route = storyRoute(props.id, props.route);
  const viewpoint = () => storyViewpointOf(props.spaceViewpoint);
  const Content = () => {
    const screen = untrack(() => props.story());
    return (
      <RouteBody route={route} storyId={props.id} viewpoint={viewpoint()}>
        {screen}
      </RouteBody>
    );
  };
  if (admin)
    return (
      <Application scope="administration">
        {untrack(() => props.story())}
      </Application>
    );
  return (
    <Application
      status={<StoryAppStatus cause={cause} />}
      account={
        <AppHeaderGlobalMenuView
          identity={STORY_SIGNED_IN_IDENTITY}
          connectivity={storyConnectivityStatus(cause)}
          onNavigate={fn()}
        />
      }
      notifications={
        <StorySpaceBarDestinations unread={STORY_UNREAD_NOTIFICATIONS} />
      }
      navigation={
        <AppBarView
          tabs={STORY_APP_TABS}
          pathname={route.pathname}
          onSelect={fn()}
        />
      }
    >
      <Show when={route.spaceBody === 'shell'} fallback={<Content />}>
        <StorySpaceSession viewpoint={viewpoint()}>
          <Content />
        </StorySpaceSession>
      </Show>
    </Application>
  );
}
