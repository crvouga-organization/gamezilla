import type { Deferred } from '@platform/async-shared/deferred';
import { untilItWorks } from '@platform/async-shared/until-it-works';
import { useOptionalTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import { type Accessor, createSignal, onCleanup } from 'solid-js';

export type LiveRead<T> = {
  readonly shown: Accessor<T | undefined>;
  readonly loading: Accessor<boolean>;
  readonly failed: Accessor<boolean>;
  readonly reread: () => Promise<void>;
};

export function createLiveRead<S, T>(
  source: Accessor<S | undefined>,
  read: (source: S) => Promise<T>
): LiveRead<T> {
  const [turn, setTurn] = createSignal(0);
  const asked = createSteadyMemo(() => ({ source: source(), turn: turn() }));
  const [answered, setAnswered] = createSignal<object>();
  const [shown, setShown] = createSignal<{ readonly value: T }>();
  const [failed, setFailed] = createSignal(false);
  let waiting: (() => void)[] = [];
  const release = () => {
    const ended = waiting;
    waiting = [];
    for (const resolve of ended) resolve();
  };
  createSteadyEffect(asked, (request) => {
    const from = request.source;
    if (from === undefined) {
      release();
      return;
    }
    let newest = true;
    const land = (value: { readonly value: T } | null) => {
      if (!newest) return;
      if (value !== null) setShown(value);
      setFailed(value === null);
      setAnswered(request);
      release();
    };
    void (async () => read(from))().then(
      (value) => land({ value }),
      () => land(null)
    );
    return () => {
      newest = false;
    };
  });
  onCleanup(release);
  return {
    shown: () => shown()?.value,
    loading: () => asked().source !== undefined && answered() !== asked(),
    failed,
    reread: () => {
      const ended = new Promise<void>((resolve) => waiting.push(resolve));
      setTurn((count) => count + 1);
      return ended;
    },
  };
}

type Part<T> = Pick<Deferred<T>, 'load' | 'peek'>;
type Arrived<T> = { readonly value: T };

function alreadyHere<T>(part: Part<T>): Arrived<T> | null {
  const value = part.peek();
  return value === undefined ? null : { value };
}

function askOnce<T>(part: Part<T>, done: (value: T) => void): () => void {
  let wanted = true;
  void part.load().then(
    (value) => {
      if (wanted) done(value);
    },
    () => undefined
  );
  return () => {
    wanted = false;
  };
}

export function createArrival<T>(
  part: Part<T>,
  options: {
    readonly wanted?: Accessor<boolean> | undefined;
    readonly hurry?: Accessor<unknown> | undefined;
  } = {}
): Accessor<T | undefined> {
  const timers = useOptionalTimers();
  const [arrived, setArrived] = createSignal(alreadyHere(part));
  createSteadyEffect(
    () => ({
      missing: arrived() === null && (options.wanted?.() ?? true),
      hurry: options.hurry?.(),
    }),
    ({ missing }) => {
      if (!missing) return;
      const here = alreadyHere(part);
      if (here !== null) {
        setArrived(here);
        return;
      }
      const done = (value: T): void => void setArrived({ value });
      return timers === undefined
        ? askOnce(part, done)
        : untilItWorks({ timers, work: part.load, done });
    }
  );
  return () => arrived()?.value;
}
