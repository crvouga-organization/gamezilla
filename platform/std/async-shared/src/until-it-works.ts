import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { isDeferredDownloadError } from './deferred';

const FIRST_PAUSE_MS = 1_000;
const LONGEST_PAUSE_MS = 30_000;
const MOST_DOUBLINGS = 5;

export function pauseAfterFailures(failures: number): number {
  assert.positiveInteger(
    failures,
    'only work that failed waits before it is tried again'
  );
  const doublings = Math.min(failures - 1, MOST_DOUBLINGS);
  return Math.min(FIRST_PAUSE_MS * 2 ** doublings, LONGEST_PAUSE_MS);
}

type Repeated<T> = {
  readonly timers: Pick<Timers, 'clearTimeout' | 'setTimeout'>;
  readonly work: (isWanted: () => boolean) => Promise<T>;
  readonly pauseAfter?: ((failures: number) => number) | undefined;
  readonly done?: ((value: T) => void) | undefined;
  readonly failed?: ((error: unknown, failures: number) => void) | undefined;
};

class Attempts<T> {
  private readonly again: () => void;
  private readonly isWanted: () => boolean;
  private waiting: { readonly timer: unknown } | null = null;
  private failures = 0;
  private isOver = false;

  constructor(private readonly args: Repeated<T>) {
    assert.defined(args.timers, 'repeated work needs timers for its pauses');
    this.again = () => this.begin();
    this.isWanted = () => !this.isOver;
  }

  begin(): void {
    assert.ok(!this.isOver, 'work that was called off begins no more');
    this.waiting = null;
    void this.args.work(this.isWanted).then(
      (value) => {
        if (!this.isOver) this.args.done?.(value);
      },
      (error: unknown) => {
        if (!this.isOver) this.pause(error);
      }
    );
  }

  private pause(error: unknown): void {
    assert.equals(this.waiting, null, 'one attempt is followed by one pause');
    this.failures += 1;
    const { pauseAfter = pauseAfterFailures } = this.args;
    const pause = pauseAfter(this.failures);
    this.waiting = { timer: this.args.timers.setTimeout(this.again, pause) };
    this.args.failed?.(error, this.failures);
  }

  callOff(): void {
    this.isOver = true;
    if (this.waiting !== null)
      this.args.timers.clearTimeout(this.waiting.timer);
    this.waiting = null;
    assert.equals(this.waiting, null, 'work that is over waits for nothing');
  }
}

export function untilItWorks<T>(args: Repeated<T>): () => void {
  const attempts = new Attempts(args);
  attempts.begin();
  return () => attempts.callOff();
}

export function startLater(
  later: ((begin: () => void) => void) | null,
  start: () => () => void
): () => void {
  let stop: (() => void) | null = () => undefined;
  const begin = (): void => {
    if (stop !== null) stop = start();
  };
  if (later === null) begin();
  else later(begin);
  return () => {
    stop?.();
    stop = null;
  };
}

export function onceItWorked<T>(work: () => Promise<T>): () => Promise<T> {
  let answer: Promise<T> | undefined;
  return () => {
    answer ??= work().catch((error: unknown) => {
      answer = undefined;
      throw error;
    });
    return answer;
  };
}

export function tellOnce(
  tell: (error: unknown) => void
): (error: unknown) => void {
  let told = false;
  return (error) => {
    if (told || isDeferredDownloadError(error)) return;
    told = true;
    tell(error);
  };
}
