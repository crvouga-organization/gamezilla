/// <reference lib="dom" />

import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

function action(name: string, act: () => void) {
  return defineAction<null>({ name, act });
}

function clickThatThrows(): void {
  const button = document.createElement('button');
  button.addEventListener('click', () => {
    throw new Error('the click handler gave up');
  });
  document.body.append(button);
  button.click();
  button.remove();
}

export const STRAYS = systemTarget<null>({
  id: 'test/strays',
  title: 'Mistakes that nothing in the program notices',
  domain: 'recovery',
  sources: ['product/developer-tools/scenario-player-harness'],
  mechanisms: ['model-based'],
  simulation: 'Nothing outside this fixture exists.',
  system: defineSystem<null>({
    name: 'strays',
    create: () => null,
    observe: () => ({}),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [
      action('forgetAnError', () => {
        void Promise.reject(new Error('nobody waits for this'));
      }),
      action('throwInACallback', () => {
        queueMicrotask(() => {
          throw new Error('the callback gave up');
        });
      }),
      action('clickThatThrows', clickThatThrows),
      action('handleAnError', () => {
        Promise.reject(new Error('somebody waits for this')).catch(
          () => undefined
        );
      }),
    ],
  }),
  invariants: [],
  maxSteps: 4,
});
