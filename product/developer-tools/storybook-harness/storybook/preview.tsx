import { i18n as globalI18n, setupI18n } from '@lingui/core';
import { compileMessage } from '@lingui/message-utils/compileMessage';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Clock, Timers } from '@platform/clock-shared/types';
import {
  applyStorySafeArea,
  ExampleHost,
  fillStoryViewport,
  ProductExample,
  RoutedExample,
  type ScenarioRouter,
} from '@platform/design-system-client/testing/examples';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import {
  backgrounds,
  viewports,
} from '@platform/ui-client/testing/examples/conditions';
import {
  SPACE_STORY_VIEWPOINT_GLOBAL,
  SPACE_STORY_VIEWPOINT_TOOLBAR,
} from '@product/space-ui-client/testing/examples/space-story-viewpoint';
import type { JSX } from '@solidjs/web';
import { createEffect, onCleanup, Show } from 'solid-js';
import { addons } from 'storybook/preview-api';
import { configure, fn } from 'storybook/test';
import { createJSXDecorator, type Preview } from 'storybook-solidjs-vite';
import { applyDecorators as applySolidDecorators } from 'storybook-solidjs-vite/renderer/solid-next';
import { createStoryAudioPort, createStoryLiveClock } from './story-audio';
import { loadStoryCode } from './story-code';
import { loadStoryFonts } from './story-fonts';
import { createStoryLiveTimers } from './story-live-timers';
import { trackStoryReadiness } from './story-readiness';
import { untrackedStory } from './untracked-story';

globalI18n.setMessagesCompiler(compileMessage);
globalI18n.loadAndActivate({ locale: 'en', messages: {} });
configure({ defaultIgnore: 'script, style, [data-ui-sdk-announcer]' });

function createStoryRouter(): ScenarioRouter {
  return {
    push: fn().mockName('router.push'),
    replace: fn().mockName('router.replace'),
    back: fn().mockName('router.back'),
    canGoBack: () => false,
  };
}

type ProductShell = (props: {
  spaceViewpoint: unknown;
  minimizedSpace?: unknown;
  safeArea?: unknown;
  story: () => JSX.Element;
  id: string;
  route: unknown;
  table: unknown;
  args: unknown;
}) => JSX.Element;

function isProductShell(annotation: unknown): annotation is ProductShell {
  return typeof annotation === 'function';
}

type ShellStory = {
  readonly id: string;
  readonly spaceViewpoint: unknown;
  readonly minimizedSpace: unknown;
  readonly safeArea: unknown;
  readonly args: unknown;
};

function withOptionalRouter(
  parameters: Record<string, unknown>,
  shellStory: ShellStory,
  story: () => JSX.Element
): JSX.Element {
  if (parameters['appRouter'] !== true) {
    return parameters['appViewport'] === true ? (
      <ProductExample>{story()}</ProductExample>
    ) : (
      story()
    );
  }
  const Shell = parameters['productShell'];
  if (!isProductShell(Shell))
    throw new Error('Product shell preview annotation is missing');
  return (
    <RoutedExample router={createStoryRouter()}>
      <Show when={parameters['appFrame'] !== false} fallback={story()}>
        <ProductExample>
          <Shell
            story={story}
            id={shellStory.id}
            route={parameters['storyRoute']}
            table={parameters['table']}
            spaceViewpoint={shellStory.spaceViewpoint}
            minimizedSpace={shellStory.minimizedSpace}
            safeArea={shellStory.safeArea}
            args={shellStory.args}
          />
        </ProductExample>
      </Show>
    </RoutedExample>
  );
}

function advanceTimeOnEvent(
  canvasElement: HTMLElement,
  advanceBy: (ms: number) => void,
  timeStep: () => unknown
): void {
  const advance = (event: Event): void => {
    const ms: unknown = 'detail' in event ? event.detail : undefined;
    if (typeof ms === 'number' && Number.isFinite(ms) && ms >= 0) advanceBy(ms);
  };
  canvasElement.addEventListener('advance-story-time', advance);
  onCleanup(() =>
    canvasElement.removeEventListener('advance-story-time', advance)
  );
  createEffect(
    () => Number(timeStep() ?? 0),
    (ms) => {
      if (Number.isFinite(ms) && ms > 0) advanceBy(ms);
    }
  );
}

type StoryRuntime = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly audio?: AudioPlaybackPort | undefined;
};

function createStoryRuntime(
  liveAudio: boolean,
  canvasElement: HTMLElement,
  timeStep: () => unknown
): StoryRuntime {
  if (liveAudio) {
    const audio = createStoryAudioPort();
    const timers = createStoryLiveTimers();
    onCleanup(() => {
      timers.dispose();
      audio.dispose();
    });
    return {
      clock: createStoryLiveClock(),
      timers,
      audio,
    };
  }
  const harness = createHarnessClock({ startMs: 1_700_000_000_000 });
  advanceTimeOnEvent(canvasElement, harness.clock.advance, timeStep);
  return {
    clock: harness.clock,
    timers: harness.timers,
  };
}

const withProviders = createJSXDecorator((Story, context) => {
  const safeArea = () =>
    context.parameters['safeArea'] ?? context.globals['safeArea'] ?? 'none';
  createEffect(safeArea, (area) =>
    applyStorySafeArea(context.canvasElement, area)
  );
  if (context.viewMode === 'story') {
    fillStoryViewport(context.canvasElement, context.parameters['layout']);
    onCleanup(
      trackStoryReadiness(
        context.canvasElement,
        context.id,
        addons.getChannel()
      )
    );
  }
  const runtime = createStoryRuntime(
    context.parameters['liveAudio'] === true,
    context.canvasElement,
    () => context.globals['timeStep']
  );
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  i18n.setMessagesCompiler(compileMessage);
  return (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={runtime.clock} timers={runtime.timers}>
        <ExampleHost
          globals={context.globals}
          audio={runtime.audio}
          scope={
            context.parameters['appRouter'] === true
              ? 'application'
              : 'component'
          }
        >
          {withOptionalRouter(
            context.parameters,
            {
              id: context.id,
              spaceViewpoint: context.globals[SPACE_STORY_VIEWPOINT_GLOBAL],
              minimizedSpace:
                context.parameters['minimizedSpace'] ??
                context.globals['minimizedSpace'] ??
                'none',
              get safeArea() {
                return safeArea();
              },
              args: context.args,
            },
            () => (
              <Story />
            )
          )}
        </ExampleHost>
      </ClockProvider>
    </I18nProvider>
  );
});

export default {
  decorators: [withProviders],
  applyDecorators: (story, decorators) =>
    untrackedStory(applySolidDecorators(story, decorators)),
  loaders: [
    async () => {
      await loadStoryFonts(document.fonts);
      return {};
    },
    async () => {
      await loadStoryCode();
      return {};
    },
  ],
  initialGlobals: {
    theme: 'dark',
    spaceGame: 'light-cycles',
    [SPACE_STORY_VIEWPOINT_GLOBAL]: 'host',
    minimizedSpace: 'none',
    safeArea: 'none',
    motion: 'reduced',
    timeStep: '0',
    backgrounds: { value: 'canvas', grid: false },
    a11y: { manual: true },
    measureEnabled: false,
    outline: false,
  },
  globalTypes: {
    [SPACE_STORY_VIEWPOINT_GLOBAL]: SPACE_STORY_VIEWPOINT_TOOLBAR,
    theme: {
      description: 'Color scheme for the design system preview',
      toolbar: {
        icon: 'mirror',
        items: [
          { value: 'dark', title: 'Dark' },
          { value: 'light', title: 'Light' },
        ],
      },
    },
    timeStep: {
      description: 'Advance virtual time without wall timers',
      toolbar: {
        icon: 'timer',
        items: [
          { value: '0', title: 'Paused' },
          { value: '1000', title: 'Advance 1 second' },
          { value: '5000', title: 'Advance 5 seconds' },
        ],
      },
    },
    motion: {
      description: 'Reduced for stable screenshots; system follows the browser',
      toolbar: { icon: 'play', items: ['reduced', 'system'] },
    },
    spaceGame: {
      description: 'Game shown by the Space screen stories',
      toolbar: {
        icon: 'component',
        items: [
          { value: 'light-cycles', title: 'Light Cycles' },
          { value: 'chess', title: 'Chess' },
          { value: 'hearts', title: 'Hearts' },
          { value: 'battleship', title: 'Battleship' },
          { value: 'word-tiles', title: 'Word Tiles' },
        ],
      },
    },
    minimizedSpace: {
      description: 'Show a minimized live space dock or bar pill in the shell',
      toolbar: {
        icon: 'bottombar',
        items: [
          { value: 'none', title: 'No minimized space' },
          { value: 'live', title: 'Live space' },
          { value: 'reconnecting', title: 'Reconnecting space' },
          { value: 'multiple', title: 'Multiple live spaces' },
        ],
      },
    },
    safeArea: {
      description: 'Simulate device bottom safe-area inset',
      toolbar: {
        icon: 'mobile',
        items: [
          { value: 'none', title: 'No bottom inset' },
          { value: 'iphone', title: 'iPhone safe area (34px)' },
        ],
      },
    },
  },
  parameters: {
    layout: 'fullscreen',
    a11y: { test: 'error' },
    controls: { expanded: true, sort: 'requiredFirst' },
    backgrounds,
    options: {
      storySort: {
        method: 'alphabetical',
        locales: 'en-US',
        order: [
          'Start here',
          'Screens',
          ['Space'],
          'Templates',
          'Organisms',
          'Molecules',
          'Atoms',
          'Foundations',
        ],
      },
    },
    viewport: { options: viewports },
  },
} satisfies Preview;
