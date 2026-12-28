import { maybeMissing } from './maybe-missing';

const RESIZE_NOTICE = 'ResizeObserver loop';

export function isResizeNotice(
  event: Event & { readonly message?: unknown }
): boolean {
  const message = maybeMissing(event.message);
  return typeof message === 'string' && message.startsWith(RESIZE_NOTICE);
}
