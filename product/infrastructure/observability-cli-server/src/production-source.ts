import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  createArchiveMetricSource,
  type MetricSource,
} from '@platform/observability-archive-shared/metric-archive';
import { ArchiveTraceStore } from '@platform/observability-cli-shared/archive-traces';

export type ProductionArchive = {
  readonly environment: string;
  readonly store: ObjectStore | null;
  readonly missing: readonly string[];
};

export class SourceUnavailable extends Error {}

function requireArchiveStore(archive: ProductionArchive | undefined): {
  readonly environment: string;
  readonly store: ObjectStore;
} {
  if (archive === undefined)
    throw new SourceUnavailable(
      'the production telemetry archive is read through `bun obs` (product/infrastructure/infra-secrets-server/scripts/obs.ts), which supplies its object store'
    );
  if (archive.store === null)
    throw new SourceUnavailable(
      `the telemetry archive needs ${archive.missing.join(', ')}. For a crash reference, run Ops Diagnostics on main (ops-diagnostics.yml) with traces_only=true and trace_ids set to the reference`
    );
  return { environment: archive.environment, store: archive.store };
}

export function productionTraceStore(
  archive: ProductionArchive | undefined,
  now: () => number
): ArchiveTraceStore {
  const { store, environment } = requireArchiveStore(archive);
  return new ArchiveTraceStore({
    store,
    environment,
    now,
    source: `archive:${environment}`,
  });
}

export function productionMetricSource(
  archive: ProductionArchive | undefined,
  now: () => number
): MetricSource {
  const { store, environment } = requireArchiveStore(archive);
  return createArchiveMetricSource({
    store,
    environment,
    now,
    compact: false,
  });
}
