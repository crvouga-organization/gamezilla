import { type JSX, render } from '@solidjs/web';

export const ACTOR_ATTR = 'data-actor';
type ActorViewport = { readonly width: number; readonly height: number };

export function multiActorHost(document: Document) {
  const host = document.createElement('div');
  host.setAttribute('data-component', 'MultiAppHost');
  document.body.appendChild(host);
  return host;
}

export function resizeActor(container: HTMLElement, size: ActorViewport) {
  container.style.width = `${size.width}px`;
  container.style.height = `${size.height}px`;
}

function createActorContainer(
  document: Document,
  actorId: string,
  size: ActorViewport
): HTMLElement {
  const container = document.createElement('div');
  container.setAttribute(ACTOR_ATTR, actorId);
  container.setAttribute('data-component', 'SolidDomActor');
  resizeActor(container, size);
  container.style.position = 'relative';
  container.style.overflow = 'hidden';
  container.style.display = 'flex';
  container.style.flexDirection = 'column';
  return container;
}

export type SolidMount = {
  readonly container: HTMLElement;
  readonly dispose: () => void;
};

export function mountSolidRoot(
  component: () => JSX.Element,
  parent: HTMLElement,
  actorId: string,
  size: ActorViewport
): SolidMount {
  const container = createActorContainer(parent.ownerDocument, actorId, size);
  parent.appendChild(container);
  const disposeRoot = render(component, container);
  return {
    container,
    dispose: () => {
      disposeRoot();
      container.remove();
    },
  };
}
