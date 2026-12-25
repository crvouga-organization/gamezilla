import { MOBILE_APP_ORIGINS } from '@product/app-root-shared/cors';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { workerEnvToSecretRecord } from '@product/app-root-shared/env';
import { resolveWebClientOrigin } from '@product/app-root-shared/web-client-origin';

export function bugReportOrigins(
  env: ApiWorkerEnv,
  origin: string
): readonly string[] {
  const bindings = workerEnvToSecretRecord(env);
  const declared = ['WEB_CLIENT_ORIGIN', 'WEB_CLIENT_APEX_ORIGIN']
    .map((name) => bindings[name]?.trim() ?? '')
    .filter((value) => value.length > 0);
  return [
    ...new Set([
      ...(declared.length > 0
        ? declared
        : [resolveWebClientOrigin(env.API_URL?.trim() || origin)]),
      origin,
      ...MOBILE_APP_ORIGINS,
    ]),
  ];
}
