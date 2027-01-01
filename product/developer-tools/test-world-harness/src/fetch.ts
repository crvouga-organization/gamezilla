import type { ServerHttp } from '@product/app-module-shared/sync';
import { serveFetch } from '@product/app-root-shared/serve-fetch';

export type SerializedFetch = {
  readonly fetch: ServerHttp;
  readonly drain: () => Promise<void>;
};

export function serializeFetch(
  handle: (request: Request) => Promise<Response>
): SerializedFetch {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    fetch: serveFetch((request) => {
      const serverWork = tail.then(() => {
        request.signal.throwIfAborted();
        return handle(request);
      });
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
