import type { ProductHarnessLogBuffer } from '@platform/test-console-shared/ports';
import type { ServerHttp } from '@product/app-module-shared/sync';
import {
  requestMethod,
  requestPath,
} from '@product/test-world-harness/http-request';

export function loggingFetch(
  fetchFn: ServerHttp,
  logs: ProductHarnessLogBuffer,
  ingressLogs: ProductHarnessLogBuffer,
  now: () => number
): ServerHttp {
  return async (input, init) => {
    const method = requestMethod(input, init);
    const path = requestPath(input);
    try {
      const res = await fetchFn(input, init);
      const level: 'info' | 'warn' = res.ok ? 'info' : 'warn';
      const entry = {
        at: now(),
        level,
        msg: `${method} ${path} → ${res.status}`,
      };
      logs.append(entry);
      ingressLogs.append(entry);
      return res;
    } catch (err) {
      const entry = {
        at: now(),
        level: 'error' as const,
        msg: `${method} ${path} → error`,
        context: {
          error: err instanceof Error ? err.message : String(err),
        },
      };
      logs.append(entry);
      ingressLogs.append(entry);
      throw err;
    }
  };
}
