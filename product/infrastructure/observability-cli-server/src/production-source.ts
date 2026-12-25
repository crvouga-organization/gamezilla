import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ArchiveTraceStore } from '@platform/observability-cli-shared/archive-traces';

export type ProductionArchive = {
  readonly environment: string;
  readonly store: ObjectStore | null;
  readonly missing: readonly string[];
};

export class SourceUnavailable extends Error {}

export function productionTraceStore(
  archive: ProductionArchive | undefined,
  now: () => number
): ArchiveTraceStore {
  if (archive === undefined)
    throw new SourceUnavailable(
      'the production telemetry archive is read through `bun obs` (product/infrastructure/infra-secrets-server/scripts/obs.ts), which supplies its object store'
    );
  if (archive.store === null)
    throw new SourceUnavailable(
      `the telemetry archive needs ${archive.missing.join(', ')}; next: run \`bun obs ... --source prod\` so they load from the secret store, or set them`
    );
  return new ArchiveTraceStore({
    store: archive.store,
    environment: archive.environment,
    now,
    source: `archive:${archive.environment}`,
  });
}
