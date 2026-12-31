import { AssertCrashError } from './assert-crash-error';
import { registerCrashHandler } from './crash';

type CrashObserver = (crash: AssertCrashError) => void;

const HEARS_FIRST = Number.MIN_SAFE_INTEGER;

const observers = new Set<CrashObserver>();

function tellObservers(
  message: string,
  context?: Record<string, unknown>
): void {
  const crash = new AssertCrashError(message, context);
  for (const observe of observers) observe(crash);
}

export function observeCrashes(observer: CrashObserver): () => void {
  const stopHearing = registerCrashHandler({
    priority: HEARS_FIRST,
    match: () => true,
    crash: tellObservers,
  });
  observers.add(observer);
  return () => {
    observers.delete(observer);
    stopHearing();
  };
}
