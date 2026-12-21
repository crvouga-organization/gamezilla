import type { OpenHarness } from '@libs/harness-ts/open-harness';
import type { OpenPackageHarness } from '@libs/harness-ts/spec-world';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';
import { openHarness } from './open-app-harness';

function checkFailure(finish: () => void, cause: unknown): never {
  try {
    finish();
  } catch (diagnostic) {
    throw new AggregateError(
      [cause, diagnostic],
      'Runtime scenario and Solid diagnostics both failed',
      { cause }
    );
  }
  throw cause;
}

export const openCheckedScenario: OpenPackageHarness = async (options) => {
  const finish = observeSolidDiagnostics();
  let run: OpenHarness;
  try {
    run = await openHarness(options);
  } catch (cause) {
    return checkFailure(finish, cause);
  }
  return {
    ...run,
    async [Symbol.asyncDispose]() {
      try {
        await run[Symbol.asyncDispose]();
      } catch (cause) {
        return checkFailure(finish, cause);
      }
      finish();
    },
  };
};
