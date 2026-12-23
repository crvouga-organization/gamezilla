import { MOBILE_APP_ORIGINS } from '@libs/app-root-shared-ts/cors';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { workerEnvToSecretRecord } from '@libs/app-root-shared-ts/env';
import { resolveWebClientOrigin } from '@libs/app-root-shared-ts/web-client-origin';

export function bugReportOrigins(
  env: ApiWorkerEnv,
  origin: string
): readonly string[] {
  const bindings = workerEnvToSecretRecord(env);
  const declared = ['WEB_CLIENT_ORIGIN', 'WEB_CLIENT_APEX_ORIGIN']
    .map((name) => bindings[name]?.trim() ?? '')
    .filter((value) => value.length > 0);
  const apiUrl = env.API_URL?.trim() ?? '';
  return [
    ...new Set([
      ...(declared.length > 0
        ? declared
        : [resolveWebClientOrigin(apiUrl === '' ? origin : apiUrl)]),
      origin,
      ...MOBILE_APP_ORIGINS,
    ]),
  ];
}
