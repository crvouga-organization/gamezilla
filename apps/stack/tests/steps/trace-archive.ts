import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@libs/app-root-server-ts/telemetry-archive-store';
import type { TraceArchive } from '@libs/observability-server-ts/app-trace-probe';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';

export function traceArchive(
  http: HttpClient,
  environment: string
): TraceArchive {
  const store = telemetryArchiveStore(process.env, http);
  if (store === null)
    throw new Error(
      `${missingTelemetryArchiveSettings(process.env).join(', ')} missing from the secrets env, so the telemetry archive cannot be read`
    );
  return { store, environment };
}
