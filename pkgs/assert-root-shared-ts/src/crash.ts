import { AssertCrashError } from './assert-crash-error';
import type { CrashHandler } from './crash-handler';
import { FallbackCrashHandler } from './crash-handler-default';

const handlers: CrashHandler[] = [];
const crashState = { active: false, count: 0 };

export function getCrashCount(): number {
  return crashState.count;
}

export function registerCrashHandler(handler: CrashHandler): () => void {
  handlers.push(handler);
  handlers.sort((a, b) => a.priority - b.priority);
  return () => {
    const i = handlers.indexOf(handler);
    if (i >= 0) handlers.splice(i, 1);
  };
}

function dispatchCrash(
  message: string,
  context?: Record<string, unknown>
): never {
  crashState.count += 1;
  if (crashState.active) {
    throw new AssertCrashError(message, {
      ...context,
      reentrantCrash: true,
    });
  }
  crashState.active = true;
  try {
    for (const h of handlers) {
      if (h.match()) {
        h.crash(message, context);
        throw new AssertCrashError(message, context);
      }
    }
    const fallback = new FallbackCrashHandler();
    fallback.crash(message, context);
    throw new AssertCrashError(message, context);
  } finally {
    crashState.active = false;
  }
}

export function crash(
  condition: boolean,
  message: string,
  context?: Record<string, unknown>
): asserts condition {
  if (condition) return;
  dispatchCrash(message, context);
}
