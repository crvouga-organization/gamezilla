import { API_PATH_PREFIX } from '@product/app-root-shared/auth-provider';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { appAuth } from '@product/auth-shared/auth-context';
import { bugReporterTrustOnServer } from '@product/permissions-server/bug-reporter-trust';
import { Hono } from 'hono';
import { BUG_REPORTER_TRUST_PATH } from './bug-reporter-trust-path';

export function createBugReporterTrustApp(): Hono<ApiHonoEnv> {
  return new Hono<ApiHonoEnv>().get(
    BUG_REPORTER_TRUST_PATH.slice(API_PATH_PREFIX.length),
    async (c) => {
      const { sqlClient, sessionAuth, clock } = requireRequestStore();
      const actor = appAuth(
        await sessionAuth.resolveAuthContext(sqlClient, c.req.raw)
      );
      const trust = await bugReporterTrustOnServer(sqlClient, {
        actor,
        nowMs: clock.now(),
      });
      return c.json({ trust }, 200, { 'Cache-Control': 'no-store' });
    }
  );
}
