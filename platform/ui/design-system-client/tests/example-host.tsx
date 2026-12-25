import type { AudioPlaybackPort } from '@pkgs/sounds-shared-ts/ports';
import {
  type AppRouter,
  StaticAppRouterProvider,
} from '@pkgs/ui-root-client-ts/app-router';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { storyReducedMotion } from '@pkgs/ui-root-client-ts/testing/examples/conditions';
import { ToastProvider } from '@pkgs/ui-root-client-ts/toaster';
import type { JSX } from '@solidjs/web';
import { DesignSystemProvider } from '../src/design-system-provider';
import '@pkgs/ui-root-client-ts/fonts';
import '@pkgs/ui-root-client-ts/application.css';
import '@pkgs/ui-root-client-ts/social-sign-in-button/google-font.css';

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
      reducedMotion={storyReducedMotion(props.globals)}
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
