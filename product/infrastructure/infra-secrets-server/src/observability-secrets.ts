import { ObservabilitySecretName as Name } from '@product/infra-observability-shared/secret-names';
import { requireNonEmpty, Secret } from '@product/infra-secrets-shared/secret';
import { validateReadonlyDatabaseUrl } from './db-url';

const PROVISIONED =
  'Written by `@product/infra-server#apply:foundation` (OpenTofu).';

export const CLOUDFLARE_ANALYTICS_TOKEN = new Secret({
  name: Name.cloudflareAnalyticsToken,
  hint: `Read-only Cloudflare usage token for the measured cost check. ${PROVISIONED}`,
  optional: true,
  managedBy: 'tofu',
  validate: async (i) =>
    requireNonEmpty(i.secretValue, Name.cloudflareAnalyticsToken),
});

export const OBS_READONLY_DATABASE_URL = new Secret({
  name: Name.readonlyDatabaseUrl,
  hint: `SELECT-only URL for resolving a person's name. The Postgres role is obs_read. ${PROVISIONED}`,
  optional: true,
  managedBy: 'tofu',
  validate: validateReadonlyDatabaseUrl,
});
