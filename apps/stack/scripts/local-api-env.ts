import { HARNESS_AUTH_SECRET } from '@product/app-module-shared/harness-constants';
import { localProcessEnv } from './local-process-env';

export const LOCAL_MONITOR_TOKEN =
  'localhost-synthetic-monitor-only-000000000000';

export function localApiEnv(
  source: Readonly<Record<string, string | undefined>>
) {
  return {
    ...localProcessEnv(source),
    ...(source['USAGE_LIMITS_JSON'] === undefined
      ? {}
      : { USAGE_LIMITS_JSON: source['USAGE_LIMITS_JSON'] }),
    SECRETS_ENV: 'dev',
    AUTH_SECRET: HARNESS_AUTH_SECRET,
    SYNTHETIC_MONITOR_TOKEN: LOCAL_MONITOR_TOKEN,
  };
}
