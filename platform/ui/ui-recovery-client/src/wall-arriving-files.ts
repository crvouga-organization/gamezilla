// @io-wall-ok network timers

import { createFileArrivals } from '@platform/async-shared/arriving-files';

function shippedWithTheApp(): boolean {
  return location.hostname === 'localhost' && location.port === '';
}

function isLinked(url: string): boolean {
  return document.querySelector(`link[href="${url}"]`) !== null;
}

function compileEarly(url: string): void {
  if (!url.endsWith('.js')) return;
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.crossOrigin = '';
  link.href = url;
  link.id = 'downloaded-' + link.href;
  document.head.append(link);
}

export const fileArrives = createFileArrivals({
  isHere: (url) => shippedWithTheApp() || isLinked(url),
  request: (url, init) => fetch(url, init),
  prepare: compileEarly,
  monotonicNow: () => performance.now(),
  timers: {
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (handle) => {
      if (typeof handle === 'number') clearTimeout(handle);
    },
  },
});
