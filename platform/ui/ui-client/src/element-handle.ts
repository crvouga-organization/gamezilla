import { type Accessor, createSignal } from 'solid-js';

declare const HANDLE_KIND: unique symbol;

export type ElementHandle<Kind extends string> = {
  readonly [HANDLE_KIND]?: Kind;
};

type Attachment = {
  readonly attach: (element: HTMLElement) => void;
  readonly detach: (element: HTMLElement) => void;
};

const ATTACHMENTS = new WeakMap<object, Attachment>();

export type ElementHandleSource<Kind extends string> = {
  readonly handle: ElementHandle<Kind>;
  readonly element: Accessor<HTMLElement | undefined>;
  readonly current: () => HTMLElement | undefined;
};

export function createElementHandle<
  Kind extends string,
>(): ElementHandleSource<Kind> {
  let current: HTMLElement | undefined;
  const [attached, setAttached] = createSignal<HTMLElement>();
  const handle: ElementHandle<Kind> = Object.freeze({});
  ATTACHMENTS.set(handle, {
    attach: (element) => {
      current = element;
      setAttached(() => element);
    },
    detach: (element) => {
      if (current !== element) return;
      current = undefined;
      setAttached(undefined);
    },
  });
  const element = (): HTMLElement | undefined => {
    attached();
    return current;
  };
  return { handle, element, current: () => current };
}

export function attachElement(
  handle: ElementHandle<string>,
  element: HTMLElement
): void {
  ATTACHMENTS.get(handle)?.attach(element);
}

export function detachElement(
  handle: ElementHandle<string>,
  element: HTMLElement
): void {
  ATTACHMENTS.get(handle)?.detach(element);
}

type Stop = () => void;

export function whenInPage(
  element: Element,
  start: (view: Window & typeof globalThis) => Stop | undefined
): Stop {
  let stop: Stop | undefined;
  const begin = (): boolean => {
    const view = element.ownerDocument.defaultView;
    if (view === null) return false;
    stop = start(view);
    return true;
  };
  if (begin()) return () => stop?.();
  const arrival = new MutationObserver(() => {
    if (begin()) arrival.disconnect();
  });
  arrival.observe(document, { childList: true, subtree: true });
  return () => {
    arrival.disconnect();
    stop?.();
  };
}
