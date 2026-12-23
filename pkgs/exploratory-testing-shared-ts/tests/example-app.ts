import type { SystemDefinition } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineProperty } from '@pkgs/harness-root-shared-ts/define-property';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';

export type ExampleApp = {
  n: number;
  values: Record<string, string>;
};

export const inc = defineAction({
  name: 'inc',
  weight: 3,
  sample: () => (rng) => 1 + Math.floor(rng.next() * 3),
  act: (s: ExampleApp, by: number) => {
    s.n += by;
  },
});

export const dec = defineAction({
  name: 'dec',
  enabled: (s: ExampleApp) => s.n > 0,
  weight: 2,
  sample: (s: ExampleApp) => (rng) =>
    1 + Math.floor(rng.next() * Math.min(3, s.n)),
  act: (s: ExampleApp, by: number) => {
    s.n -= by;
  },
});

const put = defineAction({
  name: 'put',
  sample:
    () =>
    (rng): [string, string] => [
      rng.next() < 0.5 ? 'x' : 'y',
      `v${String(rng.next())}`,
    ],
  act: (s: ExampleApp, key: string, value: string) => {
    s.values[key] = value;
  },
});

const nonNegative = defineProperty({
  name: 'nonNegative',
  check: (s: ExampleApp) => {
    if (s.n < 0) throw new Error(`n ${String(s.n)} < 0`);
  },
});

const app = defineSystem({
  name: 'example-app',
  observe: (s: ExampleApp) => ({ n: s.n, values: { ...s.values } }),
  create: (): ExampleApp => ({ n: 0, values: {} }),
  runtimes: [
    defineRuntime({
      default: true,
      name: 'virtual',
      create: () => virtualTimeRuntime(),
    }),
  ],
  actions: [inc, dec, put],
  properties: [nonNegative],
});

export function counterTarget(
  options: Pick<SystemDefinition<ExampleApp>, 'actions' | 'settle'> = {}
) {
  return systemTarget<ExampleApp>({
    id: 'test/counter',
    title: 'A counter with a key-value store',
    domain: 'test-infrastructure',
    sources: ['pkgs/exploratory-testing-shared-ts/tests'],
    mechanisms: ['model-based'],
    simulation: 'An in-memory counter and a map.',
    system: app,
    invariants: [
      {
        id: nonNegative.name,
        property: nonNegative.name,
        contract: 'A decrement cannot make the counter negative.',
        domain: 'test-infrastructure',
        scope: 'one counter',
        timing: 'step',
        guarantee: 'safety',
        severity: 'high',
        evidence: 'the counter after each command',
        basis: 'the fixture itself',
        needs: [],
        trust: 'proven',
      },
    ],
    maxSteps: 40,
    ...options,
  });
}
