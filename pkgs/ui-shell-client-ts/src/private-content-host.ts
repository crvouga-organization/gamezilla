import { type JSX, render } from '@solidjs/web';
import { getOwner } from 'solid-js';
export const PRIVATE_REGIONS = '[data-feedback-root], [data-feedback-private]';

export function contentHost() {
  const owner = getOwner();
  return (host: HTMLElement | ShadowRoot, content: () => JSX.Element) =>
    render(content, host, undefined, { owner });
}

export function createSessionHost(document: Document) {
  const element = document.createElement('div');
  element.style.width = '100%';
  element.style.height = '100%';
  return element;
}

export const EXCLUDED_SELECTOR =
  PRIVATE_REGIONS + ', noscript, iframe[id^="__SANDBOX__"]';
