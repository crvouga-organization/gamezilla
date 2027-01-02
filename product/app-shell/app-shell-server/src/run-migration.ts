// @api-wall-ok
import { assert } from '@platform/assert-shared/singleton';
import { type MigratePostgresAppOptions, migratePostgresApp } from './migrate';
import { formatMigrateErrorDetail } from './migrate-retry';

export async function runMigration(
  options: MigratePostgresAppOptions
): Promise<void> {
  await migratePostgresApp(options).catch((error: unknown) => {
    const detail = formatMigrateErrorDetail(error);
    assert.fail('api:db:migrate failed', {
      phase: options.phase ?? 'all',
      summary: detail.summary,
      ...detail.context,
    });
  });
}
