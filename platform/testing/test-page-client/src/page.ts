/// <reference lib="dom" />
// @io-wall-ok dynamic

import { setHarnessTaskCheckpoint } from '@platform/clock-shared/harness-clock';
import { reportStrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { flush, getOwner } from 'solid-js';
import { LIBRARY_COMPLAINTS } from './library-complaints';
import { isHeardOnPage, PAGE_ERRORS } from './page-errors';
import { RESTARTS } from './restarts';

type Turn = { isDraining: boolean; dispatchDepth: number };

const MAX_PROTOTYPE_DEPTH = 64;
const SOLID_FRAME = /[\\/]@solidjs[\\/]signals[\\/]/;

function calledBySolid(): boolean {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 64;
  try {
    return SOLID_FRAME.test(new Error('probe').stack ?? '');
  } finally {
    Error.stackTraceLimit = limit;
  }
}

function drawChanges(turn: Turn): void {
  if (turn.isDraining || getOwner() !== null || calledBySolid()) return;
  turn.isDraining = true;
  try {
    flush();
  } finally {
    turn.isDraining = false;
  }
}

function raiseErrorsOfMicrotasks(turn: Turn): void {
  const nativeQueueMicrotask = globalThis.queueMicrotask;
  globalThis.queueMicrotask = (callback) => {
    nativeQueueMicrotask(() => {
      turn.isDraining = true;
      try {
        callback();
      } catch (error) {
        if (!isHeardOnPage(error)) throw error;
      } finally {
        turn.isDraining = false;
      }
    });
  };
}

function dispatchingPrototypes(): Set<object> {
  const found = new Set<object>();
  const visit = (start: unknown): void => {
    let prototype: unknown = start;
    for (
      let depth = 0;
      depth < MAX_PROTOTYPE_DEPTH &&
      typeof prototype === 'object' &&
      prototype !== null;
      depth++
    ) {
      if (Object.hasOwn(prototype, 'dispatchEvent')) found.add(prototype);
      prototype = Object.getPrototypeOf(prototype);
    }
  };
  for (const name of Object.getOwnPropertyNames(window)) {
    const value: unknown = Reflect.get(window, name);
    if (typeof value === 'function') visit(value.prototype);
  }
  visit(window);
  return found;
}

function drawAfterEveryEvent(turn: Turn): void {
  for (const prototype of dispatchingPrototypes()) {
    const dispatch: unknown = Reflect.get(prototype, 'dispatchEvent');
    if (typeof dispatch !== 'function') continue;
    Reflect.set(
      prototype,
      'dispatchEvent',
      function dispatchEvent(this: EventTarget, event: Event): unknown {
        const outer: unknown = Reflect.get(globalThis, 'event');
        Reflect.set(globalThis, 'event', event);
        turn.dispatchDepth += 1;
        try {
          const delivered: unknown = Reflect.apply(dispatch, this, [event]);
          return delivered;
        } finally {
          turn.dispatchDepth -= 1;
          Reflect.set(globalThis, 'event', outer);
          if (turn.dispatchDepth === 0) drawChanges(turn);
        }
      }
    );
  }
}

export function behaveLikeAPage(): void {
  const turn: Turn = { isDraining: false, dispatchDepth: 0 };
  raiseErrorsOfMicrotasks(turn);
  drawAfterEveryEvent(turn);
  setHarnessTaskCheckpoint(() => drawChanges(turn));
  for (const source of [PAGE_ERRORS, LIBRARY_COMPLAINTS, RESTARTS])
    reportStrayErrors(source);
}
