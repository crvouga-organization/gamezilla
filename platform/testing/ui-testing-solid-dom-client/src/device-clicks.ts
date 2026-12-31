import type { JSX } from '@solidjs/web';
import { createComponent, createContext, getOwner, useContext } from 'solid-js';

type InUse = () => boolean;

const DeviceInUse = createContext<InUse | null>(null);

const CLICKS = new Set(['click', 'submit']);

const separated = new WeakSet<Document>();

export function onDevice(
  inUse: InUse,
  app: () => JSX.Element
): () => JSX.Element {
  return () =>
    createComponent(DeviceInUse, {
      value: inUse,
      get children() {
        return app();
      },
    });
}

function deviceInUse(type: string): InUse | null {
  return CLICKS.has(type) && getOwner() !== null
    ? useContext(DeviceInUse)
    : null;
}

export function separateClicks(document: Document): void {
  if (separated.has(document)) return;
  separated.add(document);
  const listen = document.addEventListener.bind(document);
  const forget = document.removeEventListener.bind(document);
  const own = new WeakMap<object, EventListener>();
  const addEventListener: typeof document.addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ) => {
    const inUse = deviceInUse(type);
    if (inUse === null || typeof listener !== 'function') {
      listen(type, listener, options);
      return;
    }
    const hear: EventListener = (event) => {
      if (inUse()) listener.call(document, event);
    };
    own.set(listener, hear);
    listen(type, hear, options);
  };
  const removeEventListener: typeof document.removeEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ) => {
    forget(type, own.get(listener) ?? listener, options);
  };
  Object.assign(document, { addEventListener, removeEventListener });
}
