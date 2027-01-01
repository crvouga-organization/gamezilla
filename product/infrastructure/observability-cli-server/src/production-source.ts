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
      `the telemetry archive needs ${archive.missing.join(', ')}. For a crash reference, run Ops Diagnostics on main (ops-diagnostics.yml) with traces_only=true and trace_ids set to the reference`
    );
  return new ArchiveTraceStore({
    store: archive.store,
    environment: archive.environment,
    now,
    source: `archive:${archive.environment}`,
  });
}
