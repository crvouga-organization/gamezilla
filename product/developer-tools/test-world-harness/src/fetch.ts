import type { ServerHttp } from '@product/app-module-shared/sync';
import {
  type RequestHandler,
  type RunRequest,
  serveFetch,
} from '@product/app-root-shared/serve-fetch';

export type SerializedFetch = {
  readonly fetch: ServerHttp;
  readonly drain: () => Promise<void>;
};

export function serializeFetch(
  handler: RequestHandler,
  run: RunRequest = (respond) => respond()
): SerializedFetch {
  let tail = Promise.resolve();
  return {
    fetch: serveFetch(handler, (respond) => {
      const serverWork = tail.then(() => run(respond));
      tail = serverWork.then(
        () => undefined,
        () => undefined
      );
      return serverWork;
    }),
    drain: async () => {
      for (let i = 0; i < 32; i += 1) {
        const snapshot = tail;
        await snapshot.then(
          () => undefined,
          () => undefined
        );
        await Promise.resolve();
        if (tail === snapshot) return;
      }
    },
  };
}
