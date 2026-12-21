import { AsyncLocalStorage } from '@pkgs/async-local-shared-ts/async-local-storage';
import { HttpResponseScope } from './response-scope';
import type { HttpClient } from './types';

export function createScopedHttpClient(inner: HttpClient) {
  const active = new AsyncLocalStorage<HttpResponseScope>();
  return {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      return (active.getStore() ?? inner).fetch(input, init);
    },
    run<T>(operation: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve) => {
        const scope = new HttpResponseScope(inner);
        resolve(
          active.run(scope, async () => {
            let result: T | undefined;
            try {
              result = await operation();
              return result;
            } finally {
              await scope.finish(
                result instanceof Response ? result : undefined
              );
            }
          })
        );
      });
    },
  };
}
