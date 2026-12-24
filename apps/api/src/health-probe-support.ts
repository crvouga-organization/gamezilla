// @io-wall-ok random

import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import { createScopedHttpClient } from '@platform/http-client-shared/scoped-http-client';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createOnceCell } from './once-cell';
import { runWorkerHttp } from './worker-http';
import { type DbOpenObserver, ensureWorkerTelemetry } from './worker-telemetry';

export { assertNonProdDatabaseUrl } from '@product/infra-storage-shared/database-url-policy';

type ScopedHealthHttp = ReturnType<typeof createScopedHttpClient>;

const rootHealthHttpCell = createOnceCell<ScopedHealthHttp>();
const passthroughDbOpen: DbOpenObserver = (work) => work();

function scopedHealthHttp(http: HttpClient): ScopedHealthHttp {
  return rootHealthHttpCell.get(() => createScopedHttpClient(http));
}

export function runNonProdRootHealthHttp(args: {
  readonly http: HttpClient;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
  readonly invoke: (ctx: ExecutionContext) => Promise<Response>;
}): Promise<Response> {
  return runWorkerHttp(
    scopedHealthHttp(args.http),
    args.env,
    args.ctx,
    args.invoke
  );
}

export function traceRootHealthFetch(args: {
  readonly http: HttpClient;
  readonly request: Request;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
  readonly run: (
    ctx: ExecutionContext,
    observeDbOpen: DbOpenObserver
  ) => Promise<Response>;
}): Promise<Response> {
  const telemetry = ensureWorkerTelemetry(
    args.env,
    () => crypto.randomUUID(),
    scopedHealthHttp(args.http)
  );
  if (telemetry.traceFetch === undefined) {
    return args.run(args.ctx, passthroughDbOpen);
  }
  return telemetry.traceFetch({
    request: args.request,
    ctx: args.ctx,
    codeFilePath: 'apps/api/src/root-health-boot.ts',
    run: args.run,
  });
}
