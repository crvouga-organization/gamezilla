import { MULTI_APP_ACTOR_FRAME } from '@platform/ui-evidence-shared/testing/snapshot';
import {
  mountSolidRoot,
  type SolidMount,
} from '@platform/ui-client/testing/actors';
import type { RenderedApp } from '@platform/ui-testing-shared/render-adapter';
import type { JSX } from '@solidjs/web';
import type { LayoutProvider } from './dom-layout';
import type { UserEvent } from './renderer-solid-dom';
import { createSolidDomRenderedApp } from './renderer-solid-dom';

export type MountSolidAppOptions = {
  readonly document: Document;
  readonly parent?: HTMLElement | undefined;
  readonly actorId?: string | undefined;
  readonly layoutProvider?: LayoutProvider | undefined;
  readonly user?: UserEvent | undefined;
  readonly activate?: (() => void | Promise<void>) | undefined;
  readonly onUnmount?: (() => void) | undefined;
};

export function mountSolidApp(
  component: () => JSX.Element,
  options: MountSolidAppOptions
): RenderedApp {
  const parent = options.parent ?? options.document.body;
  let mount: SolidMount | null = mountSolidRoot(
    component,
    parent,
    options.actorId ?? 'app',
    MULTI_APP_ACTOR_FRAME
  );
  return createSolidDomRenderedApp({
    document: options.document,
    container: () => mount?.container ?? null,
    activate: options.activate,
    layoutProvider: options.layoutProvider,
    user: options.user,
    unmount: () => {
      mount?.dispose();
      mount = null;
      options.onUnmount?.();
    },
  });
}
