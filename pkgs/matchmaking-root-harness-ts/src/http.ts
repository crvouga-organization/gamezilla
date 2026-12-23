import type { MiddlewareHandler } from 'hono';

const HARNESS_AUTH_HEADER = 'x-test-user';

export const HARNESS_AUTH_HEADERS = {
  [HARNESS_AUTH_HEADER]: 'tester',
} as const;

export const harnessRequireAuth: MiddlewareHandler = async (c, next) => {
  if (c.req.header(HARNESS_AUTH_HEADER) === undefined) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  await next();
  return undefined;
};
