import type { HttpFetch } from '@platform/http-client-shared/types';

export type ServerContact = {
  readonly allowed: Promise<void>;
  readonly allow: () => void;
};

export function createServerContact(): ServerContact {
  const gate = Promise.withResolvers<void>();
  return { allowed: gate.promise, allow: () => gate.resolve() };
}

export function holdRequestsUntil(
  allowed: Promise<void> | undefined,
  send: HttpFetch
): HttpFetch {
  if (allowed === undefined) return send;
  let open = false;
  void allowed.then(() => {
    open = true;
  });
  return async (input, init) => {
    if (!open) await untilAllowed(allowed, requestSignal(input, init));
    return send(input, init);
  };
}

function requestSignal(
  input: RequestInfo | URL,
  init: RequestInit | undefined
): AbortSignal | null {
  return init?.signal ?? (input instanceof Request ? input.signal : null);
}

function untilAllowed(
  allowed: Promise<void>,
  signal: AbortSignal | null
): Promise<void> {
  if (signal === null) return allowed;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    void allowed.then(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    });
  });
}
