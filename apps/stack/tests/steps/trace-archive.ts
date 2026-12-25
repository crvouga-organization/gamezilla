import type { HttpClient } from '@platform/http-client-shared/types';
import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@product/app-root-server/telemetry-archive-store';
import type { TraceArchive } from '@product/infra-observability-server/app-trace-probe';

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
