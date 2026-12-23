import type { ProductHarness } from '@product/app-harness/harness';
import type { OpenHarness } from '@product/app-harness/open-harness';

function unused(member: string): never {
  throw new Error(`the fake open harness does not provide ${member}`);
}

function isGiven<A extends unknown[]>(
  args: A | [],
  declared: A | undefined
): args is A {
  return args.length === (declared?.length ?? 0);
}

type FakeOpenParts = {
  readonly surface: ProductHarness;
  readonly dispose: () => Promise<void>;
};

export function fakeOpenHarness(parts: FakeOpenParts): OpenHarness {
  return {
    apply: async (action, ...args) => {
      if (!isGiven(args, action.args)) {
        throw new Error(
          `the fake open harness expects ${action.name}'s arguments`
        );
      }
      await Promise.resolve(action.act(parts.surface, ...args));
    },
    read: () => unused('read'),
    assert: () => unused('assert'),
    advanceTime: () => unused('advanceTime'),
    until: () => unused('until'),
    never: () => unused('never'),
    [Symbol.asyncDispose]: parts.dispose,
  };
}
