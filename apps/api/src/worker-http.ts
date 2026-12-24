import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { readDeploymentProtection } from '@product/app-root-shared/env';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import { runHttpInvocation } from '@platform/http-client-shared/run-http-invocation';
import type { createScopedHttpClient } from '@platform/http-client-shared/scoped-http-client';

export function runWorkerHttp<T>(
  http: ReturnType<typeof createScopedHttpClient>,
  env: ApiWorkerEnv,
  ctx: ExecutionContext,
  invoke: (ctx: ExecutionContext) => Promise<T>
): Promise<T> {
  if (readDeploymentProtection(env) === 'production') return invoke(ctx);
  const foreground = Promise.withResolvers<T>();
  let hasBackground = false;
  const completion = runHttpInvocation(http, async (waitUntil) => {
    try {
      const result = await invoke({
        waitUntil(work) {
          hasBackground = true;
          waitUntil(work);
          void work.catch(foreground.reject);
        },
        passThroughOnException: () => ctx.passThroughOnException(),
      });
      if (result instanceof Response && result.status >= 500) {
        await result.body?.cancel();
        throw new Error(
          `Worker returned HTTP ${result.status} in a standard environment`
        );
      }
      if (hasBackground) foreground.resolve(result);
      return result;
    } catch (error) {
      foreground.reject(error);
      throw error;
    }
  });
  ctx.waitUntil(completion);
  void completion.then(foreground.resolve, foreground.reject);
  return foreground.promise;
}
