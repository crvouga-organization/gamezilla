import { pauseAfterFailures } from '@platform/async-shared/until-it-works';
import type { Timers } from '@platform/clock-shared/types';
import { HttpAbortError } from '@platform/http-client-shared/http-abort-error';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { mayAnswerLater } from '@product/auth-shared/identity-answer';

export type Question = () => Promise<void>;

export type AskAgain = {
  readonly later: (question: Question) => void;
  readonly forget: () => void;
  readonly stop: () => void;
};

export function createAskAgain(timers: Timers): AskAgain {
  let waiting: { readonly timer: unknown } | null = null;
  let next: Question | null = null;
  let failures = 0;
  let stopped = false;
  const forget = (): void => {
    if (waiting !== null) timers.clearTimeout(waiting.timer);
    waiting = null;
    next = null;
    failures = 0;
  };
  const ask = (): void => {
    const question = next;
    waiting = null;
    next = null;
    void question?.();
  };
  return {
    later: (question) => {
      if (stopped) return;
      next = question;
      if (waiting !== null) return;
      failures += 1;
      const pause = pauseAfterFailures(failures);
      waiting = { timer: timers.setTimeout(ask, pause) };
    },
    forget,
    stop: () => {
      forget();
      stopped = true;
    },
  };
}

type Told = (msg: string, meta?: Record<string, unknown>) => void;

export type AskingLog = { info: Told; warn: Told; error: Told };

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function askAgainOrGiveUp(
  { askAgain, log }: { readonly askAgain: AskAgain; readonly log: AskingLog },
  {
    name,
    error,
    question,
  }: {
    readonly name: string;
    readonly error: unknown;
    readonly question: Question;
  }
): void {
  if (error instanceof HttpAbortError) return;
  const giveUp = (failure: unknown): void =>
    log.error(`${name} failed`, { error: errorMessage(failure) });
  if (error instanceof HttpNetworkError)
    log.info(`${name} deferred; connection unavailable`);
  else if (mayAnswerLater(error))
    log.warn(`${name} deferred; no usable answer`, {
      error: errorMessage(error),
    });
  else {
    giveUp(error);
    return;
  }
  askAgain.later(() => question().catch(giveUp));
}

export async function askWhileWanted<T>({
  isWanted,
  ask,
  waitUntilAvailable,
}: {
  readonly isWanted: () => boolean;
  readonly ask: () => Promise<T>;
  readonly waitUntilAvailable: (() => Promise<void>) | undefined;
}): Promise<T | null> {
  try {
    return await ask();
  } catch (error) {
    const isCutOff =
      error instanceof HttpNetworkError && waitUntilAvailable !== undefined;
    if (!isCutOff) throw error;
    await waitUntilAvailable();
    return isWanted() ? await ask() : null;
  }
}
