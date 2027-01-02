// @io-wall-ok process environment network
import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@product/app-root-server/telemetry-archive-store';
import { exportSecretsMap } from '@product/infra-secrets-server/secrets-io';
import {
  fillUnsetEnv,
  OBS_QUERY_KEYS,
  PLATFORM_QUERY_KEYS,
  productionQueryRequested,
  queryKeysUnset,
  takeEnvFlag,
} from '@product/infra-secrets-shared/obs-query-env';
import { PRODUCTION_ENV_NAMES, secretsEnv } from '@product/infra-shared/envs';

async function loadQueryCredentials(
  argv: readonly string[],
  named: string | undefined,
  env: string
): Promise<void> {
  if (!productionQueryRequested(argv)) return;
  const keys = argv[0] === 'platform' ? PLATFORM_QUERY_KEYS : OBS_QUERY_KEYS;
  const ownEnvironment = named === process.env['SECRETS_ENV'];
  if (named !== undefined && !ownEnvironment)
    for (const key of keys) delete process.env[key];
  if (queryKeysUnset(process.env, keys).length === 0) return;
  try {
    const values = await exportSecretsMap(env);
    fillUnsetEnv(process.env, values, keys);
  } catch {
    process.stderr.write(
      `obs: ${env} query credentials were not loaded; continuing with the environment already set\n`
    );
  }
}

const { env: named, argv } = takeEnvFlag(process.argv.slice(2));
if (named !== undefined) {
  try {
    secretsEnv(named);
  } catch (error) {
    process.stderr.write(
      `obs: --env ${named}: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exit(2);
  }
}
const environment = named ?? PRODUCTION_ENV_NAMES[0] ?? 'prd';
process.argv = [...process.argv.slice(0, 2), ...argv];
await loadQueryCredentials(argv, named, environment);
const { archiveWithKeptDocuments, KEPT_DOCUMENTS_DIR } = await import(
  '@product/observability-cli-server/kept-documents'
);
const { runObsCli } = await import('@product/observability-cli-server/cli-io');
await runObsCli({
  production: () => ({
    environment,
    store: archiveWithKeptDocuments(
      telemetryArchiveStore(process.env, {
        fetch: (input, init) => globalThis.fetch(input, init),
      }),
      process.env[KEPT_DOCUMENTS_DIR]
    ),
    missing: missingTelemetryArchiveSettings(process.env),
  }),
});
