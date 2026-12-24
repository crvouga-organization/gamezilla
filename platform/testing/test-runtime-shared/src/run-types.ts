import type { CheckpointStep, MonitorState, Transition } from './checkpoint';
import type { Action, Property, Read } from './effect';
import type { SystemCore as System } from './registry';
import type { Session } from './runtime-types';

type ApplyRest<A extends unknown[]> = A | [];

export type Run<S> = {
  readonly apply: <A extends unknown[]>(
    action: Action<S, A>,
    ...args: NoInfer<ApplyRest<A>>
  ) => Promise<void>;
  readonly read: <T, A extends unknown[]>(
    read: Read<S, A, T>,
    ...args: A
  ) => Promise<T>;
  readonly assert: (p: Property<S>) => Promise<void>;
  readonly advanceTime: (ms: number) => Promise<void>;
  readonly until: <T>(
    read: Read<S, [], T>,
    opts?: {
      readonly maxMs?: number;
      readonly stepMs?: number;
      readonly pred?: (t: T) => boolean;
    }
  ) => Promise<T>;
  readonly never: <T>(
    read: Read<S, [], T>,
    opts: {
      readonly forMs: number;
      readonly stepMs?: number;
      readonly pred?: (t: T) => boolean;
    }
  ) => Promise<void>;
  readonly [Symbol.asyncDispose]: () => Promise<void>;
};

export type RunInternal<S> = {
  readonly surface: S;
  readonly session: Session;
  readonly system: System<S, unknown>;
  readonly args: unknown;
  readonly monitors: MonitorState<S>[];
  readonly transitions: Transition[];
  readonly steps: CheckpointStep[];
  step: number;
};
