/// <reference lib="dom" />

import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';

type Hear = (error: unknown) => void;

function createPageErrors() {
  const listeners = new Set<Hear>();
  const source: StrayErrors = {
    listen: (hear) => {
      const report = (event: Event): void => {
        hear(Reflect.get(event, 'error'));
      };
      const { prototype } = EventTarget;
      prototype.addEventListener.call(window, 'error', report);
      listeners.add(hear);
      return () => {
        listeners.delete(hear);
        prototype.removeEventListener.call(window, 'error', report);
      };
    },
  };
  return {
    source,
    raise: (error: unknown): boolean => {
      for (const hear of listeners) hear(error);
      return listeners.size > 0;
    },
  };
}

const errors = createPageErrors();

export const PAGE_ERRORS = errors.source;
export const isHeardOnPage = errors.raise;
