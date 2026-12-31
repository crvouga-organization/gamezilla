import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import {
  type AppRouter,
  StaticAppRouterProvider,
} from '@platform/ui-client/app-router';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { storyReducedMotion } from '@platform/ui-client/testing/examples/conditions';
import { ToastProvider } from '@platform/ui-client/toaster';
import type { JSX } from '@solidjs/web';
import { DesignSystemProvider } from '../src/design-system-provider';
import '@platform/ui-client/fonts';
import '@platform/ui-client/application.css';
import '@platform/ui-client/social-sign-in-button/google-font.css';
import '../storybook/viewport.css';

export type ScenarioRouter = AppRouter;

export function ExampleHost(props: {
  globals: Record<string, unknown>;
  scope: 'component' | 'application';
  audio?: AudioPlaybackPort | undefined;
  children: JSX.Element;
}): JSX.Element {
  return (
    <DesignSystemProvider
      colorScheme={props.globals['theme'] === 'light' ? 'light' : 'dark'}
      reducedMotion={storyReducedMotion(props.globals) ? true : undefined}
      transparent={props.scope === 'component'}
      audio={props.audio}
    >
      <SurfaceStackProvider>
        <ToastProvider>{props.children}</ToastProvider>
      </SurfaceStackProvider>
    </DesignSystemProvider>
  );
}

export function RoutedExample(props: {
  router: ScenarioRouter;
  children: JSX.Element;
}): JSX.Element {
  return (
    <StaticAppRouterProvider router={props.router}>
      {props.children}
    </StaticAppRouterProvider>
  );
}

export function ProductExample(props: { children: JSX.Element }): JSX.Element {
  return (
    <div class="box h-dvh min-h-0" data-component="StoryAppViewport">
      {props.children}
    </div>
  );
}

export function fillStoryViewport(canvas: HTMLElement, layout: unknown): void {
  const fill = layout === undefined || layout === 'fullscreen';
  canvas.style.display = fill ? 'flex' : '';
  canvas.style.flexDirection = fill ? 'column' : '';
  canvas.style.minHeight = fill ? '100dvh' : '';
}

export function applyStorySafeArea(
  canvas: HTMLElement,
  safeArea: unknown
): () => void {
  const root = canvas.ownerDocument.documentElement;
  if (safeArea === 'iphone') {
    root.style.setProperty('--ui-safe-area-bottom', '34px');
    return () => root.style.removeProperty('--ui-safe-area-bottom');
  }
  root.style.removeProperty('--ui-safe-area-bottom');
  return () => undefined;
}
