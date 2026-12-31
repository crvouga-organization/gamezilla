// @io-wall-ok network storage
import type {
  Send,
  TokenStore,
} from '@platform/factory-console-shared/console-ports';

export const browserSend: Send = async (request) => {
  const reply = await fetch(request.path, {
    method: request.method,
    headers: request.headers,
    ...(request.body === undefined ? {} : { body: request.body }),
  });
  const body: unknown = await reply.json().catch(() => undefined);
  return { status: reply.status, body };
};

export function sessionTokens(key: string): TokenStore {
  return {
    read: () => sessionStorage.getItem(key) ?? undefined,
    write: (token) => sessionStorage.setItem(key, token),
    clear: () => sessionStorage.removeItem(key),
  };
}
