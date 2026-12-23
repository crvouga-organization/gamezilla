import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { Rng } from '@pkgs/harness-root-shared-ts/rng';

type Stopped = { readonly flow: string; readonly go: () => void };

export type Turnstile = {
  readonly expect: (flow: string) => void;
  readonly start: (flow: string) => Promise<void>;
  readonly pause: () => Promise<void>;
  readonly leave: (flow: string) => void;
  readonly moving: () => string | null;
};

export function createTurnstile(rng: Rng): Turnstile {
  const inside = new Set<string>();
  const stopped: Stopped[] = [];
  const state: { moving: string | null; planned: boolean } = {
    moving: null,
    planned: false,
  };
  const letPass = (flow: string): void => {
    for (const one of stopped.filter((other) => other.flow === flow)) {
      stopped.splice(stopped.indexOf(one), 1);
      one.go();
    }
  };
  const release = (): void => {
    state.planned = false;
    const waiting = new Set(stopped.map(({ flow }) => flow));
    const isComplete = [...inside].every((flow) => waiting.has(flow));
    if (!isComplete || stopped.length === 0) return;
    const place = Math.floor(rng.next() * stopped.length);
    const { flow } = present(stopped[place], 'a flow that waits');
    state.moving = flow;
    letPass(flow);
  };
  const plan = (): void => {
    if (state.planned) return;
    state.planned = true;
    void waitQuiescence().then(release);
  };
  const stop = (flow: string): Promise<void> =>
    new Promise((go) => {
      stopped.push({ flow, go });
      plan();
    });
  return {
    expect: (flow) => {
      assert.ok(!inside.has(flow), 'a flow passes the turnstile once');
      inside.add(flow);
    },
    start: stop,
    pause: async () => {
      const flow = state.moving;
      if (flow === null || inside.size < 2) return;
      await stop(flow);
    },
    leave: (flow) => {
      inside.delete(flow);
      letPass(flow);
      state.moving = null;
      plan();
    },
    moving: () => state.moving,
  };
}
