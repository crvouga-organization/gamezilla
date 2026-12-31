import { createSteadyEffect } from '@platform/clock-client/steady';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { PerfSampler, PerfSnapshot } from '@product/app-root-shared/types';
import {
  createNoopPerfSampler,
  EMPTY_PERF_SNAPSHOT,
} from '@product/app-root-shared/types';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, untrack } from 'solid-js';

const PerfSamplerContext = defineContext<PerfSampler>('PerfSampler');

export type PerfSamplerProviderProps = {
  readonly children: JSX.Element;
  readonly sampler: PerfSampler;
  /** Tracked: while true the sampler runs (HUD visible). */
  readonly active: Accessor<boolean>;
};

export function PerfSamplerProvider(
  props: PerfSamplerProviderProps
): JSX.Element {
  const sampler = untrack(() => props.sampler);
  createSteadyEffect(
    () => props.active(),
    (active) => {
      if (!active) {
        sampler.stop();
        return;
      }
      sampler.start();
      return () => sampler.stop();
    }
  );
  return (
    <PerfSamplerContext.Provider value={sampler}>
      {props.children}
    </PerfSamplerContext.Provider>
  );
}

function usePerfSampler(): PerfSampler {
  return PerfSamplerContext.useOptional() ?? createNoopPerfSampler();
}

export function createPerfSnapshot(
  enabled: Accessor<boolean>
): Accessor<PerfSnapshot> {
  const sampler = usePerfSampler();
  const [snapshot, setSnapshot] =
    createSignal<PerfSnapshot>(EMPTY_PERF_SNAPSHOT);
  createSteadyEffect(
    () => enabled(),
    (on) => {
      if (!on) return;
      return sampler.subscribe((next) => setSnapshot(next));
    }
  );
  return snapshot;
}
