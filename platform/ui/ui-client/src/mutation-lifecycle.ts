import { assert } from '@platform/assert-shared/singleton';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { type Accessor, onCleanup, untrack } from 'solid-js';
import { MutationOutcomeUnknownError } from './mutation-outcome-unknown-error';
import { usePendingOperation } from './pending-navigation';
import type { UiCue } from './theme-context/index';
import { useUiCue } from './theme-context/index';

export type MutationPhase = 'idle' | 'loading' | 'success' | 'error';

export type MutationStateTransition = {
  readonly from: MutationPhase;
  readonly to: MutationPhase;
};

export type MutationCompletion =
  | Promise<void>
  | Promise<'declined' | 'handled' | undefined>;

export type WhilePersonDecides = <T>(decision: Promise<T>) => Promise<T>;

export type MutationOperation = (
  allowDeparture: () => void,
  whilePersonDecides: WhilePersonDecides
) => MutationCompletion;

export type UseMutationLifecycleParams = {
  operation: MutationOperation;
  onError?: ((error: Error) => void) | undefined;
  onPhaseChange?: ((transition: MutationStateTransition) => void) | undefined;
  successCue?: UiCue | undefined;
  errorCue?: UiCue | undefined;
};

export type UseMutationLifecycleResult = {
  phase: Accessor<MutationPhase>;
  error: Accessor<Error | null>;
  run: () => Promise<void>;
  reset: () => void;
};

export function useMutationLifecycle(
  params: UseMutationLifecycleParams
): UseMutationLifecycleResult {
  let guardsDeparture = true;
  const observation = new MutationObservation({
    operation: () => {
      guardsDeparture = true;
      return params.operation(() => {
        guardsDeparture = false;
      }, observation.whilePersonDecides);
    },
    timers: useTimers(),
    onError: (error) => params.onError?.(error),
  });
  onCleanup(observation.dispose);
  const state = createSubscriptionSignal(observation);
  const cue = useUiCue();
  const phase = (): MutationPhase => state().phase;
  const error = (): Error | null => state().error;
  usePendingOperation(
    () => phase() === 'loading' && guardsDeparture,
    observation.reset
  );
  createSteadyEffect(
    () => ({ to: phase(), notify: params.onPhaseChange }),
    (next, previous) => {
      if (previous === undefined || previous.to === next.to) return;
      untrack(() => {
        if (next.to === 'success') cue(params.successCue ?? 'success');
        if (next.to === 'error') cue(params.errorCue ?? 'error');
        next.notify?.({ from: previous.to, to: next.to });
      });
    }
  );
  return { phase, error, run: observation.run, reset: observation.reset };
}

type MutationObservationSnapshot = {
  readonly phase: MutationPhase;
  readonly error: Error | null;
};

type Observation = {
  readonly promise: Promise<void>;
  readonly finish: () => void;
};
type ObservationArgs = {
  readonly operation: () => MutationCompletion;
  readonly timers: ReturnType<typeof useTimers>;
  readonly onError?: ((error: Error) => void) | undefined;
};

const ANSWERED_WITHIN_MS = 15_000;

class MutationObservation {
  private snapshot: MutationObservationSnapshot = {
    phase: 'idle',
    error: null,
  };
  private readonly listeners = new Set<() => void>();
  private pending = false;
  private openDecisions = 0;
  private disposed = false;
  private observation: Observation | null = null;
  private timer: unknown = null;

  constructor(private readonly args: ObservationArgs) {}
  getSnapshot = (): MutationObservationSnapshot => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  run = (): Promise<void> => {
    if (this.disposed) return Promise.resolve();
    if (this.observation !== null) return this.observation.promise;
    const { promise, resolve } = Promise.withResolvers<undefined>();
    this.observation = { promise, finish: () => resolve(undefined) };
    this.publish('loading', null);
    this.expectAnswer();
    if (!this.pending) {
      this.pending = true;
      void this.startOperation();
    }
    return promise;
  };

  whilePersonDecides: WhilePersonDecides = async (decision) => {
    this.openDecisions += 1;
    this.stopExpecting();
    try {
      return await decision;
    } finally {
      this.openDecisions -= 1;
      this.expectAnswer();
    }
  };

  reset = (): void => {
    if (this.pending || this.disposed) return;
    this.publish('idle', null);
  };

  dispose = (): void => {
    this.disposed = true;
    this.finishObservation();
    this.listeners.clear();
  };

  private expectAnswer(): void {
    assert.nonNegativeInteger(
      this.openDecisions,
      'MutationObservation: decisions end once'
    );
    if (this.observation === null || this.openDecisions > 0) return;
    this.stopExpecting();
    this.timer = this.args.timers.setTimeout(() => {
      this.timer = null;
      this.publish('error', new MutationOutcomeUnknownError());
      this.finishObservation();
    }, ANSWERED_WITHIN_MS);
  }

  private stopExpecting(): void {
    assert.defined(
      this.args.timers,
      'MutationObservation: timers required to stop expecting an answer'
    );
    if (this.timer !== null) this.args.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  private async startOperation(): Promise<void> {
    let result: Awaited<MutationCompletion>;
    try {
      result = await this.args.operation();
    } catch (error) {
      this.settle(this.asError(error));
      return;
    }
    this.settle(result ?? 'success');
  }

  private asError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
  }

  private settle(result: 'success' | 'declined' | 'handled' | Error): void {
    assert.ok(
      this.pending,
      'MutationObservation: settle requires a pending operation'
    );
    this.pending = false;
    if (!this.disposed) {
      if (result instanceof Error) this.publish('error', result);
      else this.publish(result === 'success' ? 'success' : 'idle', null);
    }
    this.finishObservation();
  }

  private finishObservation(): void {
    assert.nonNegativeInteger(
      this.openDecisions,
      'MutationObservation: decisions end once'
    );
    this.stopExpecting();
    const observation = this.observation;
    this.observation = null;
    observation?.finish();
  }

  private publish(
    phase: MutationObservationSnapshot['phase'],
    error: Error | null
  ): void {
    assert.oneOf(
      phase,
      ['idle', 'loading', 'success', 'error'] as const,
      'MutationObservation: phase must be a valid MutationPhase'
    );
    this.snapshot = { phase, error };
    for (const listener of this.listeners) listener();
    if (error !== null) this.args.onError?.(error);
  }
}
