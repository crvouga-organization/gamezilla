/// <reference lib="dom" />

import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';

const PRODUCT_CRASH = 'product-crash';

export const PRODUCT_CRASHES: StrayErrors = {
  listen: (hear) => {
    const report = (event: Event): void => {
      hear(event instanceof CustomEvent ? event.detail : event);
    };
    document.addEventListener(PRODUCT_CRASH, report);
    return () => {
      document.removeEventListener(PRODUCT_CRASH, report);
    };
  },
};
