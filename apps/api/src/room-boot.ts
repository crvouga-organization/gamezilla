// @io-wall-ok random

import { present } from '@platform/assert-shared/present';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { RoomNamespace } from '@product/app-root-shared/env';
import { createRoomServerDurableObject } from '@product/room-app-server/create-room-server-durable-object';
import type { RoomServerEnv } from '@product/room-app-shared/room-server-env';
import { recordRoomUsageSummary } from './room-usage-metrics';
import { ensureRoomTelemetry } from './worker-telemetry';

export type RoomWorkerEnv = {
  readonly ROOM?: RoomNamespace;
  readonly PUBSUB_HUB?: RoomNamespace;
  readonly AUTH_SECRET?: string;
  readonly BUILD_SHA?: string;
  readonly OBSERVABILITY_ENABLED?: string;
  readonly OTEL_EXPORTER_OTLP_ENDPOINT?: string;
  readonly S3_ACCESS_KEY_ID?: string;
  readonly S3_SECRET_ACCESS_KEY?: string;
  readonly S3_BUCKET?: string;
  readonly S3_ENDPOINT?: string;
  readonly S3_REGION?: string;
  readonly DEPLOYMENT_ENVIRONMENT?: string;
  readonly DEPLOYMENT_PROTECTION?: string;
};

type RoomTelemetryRuntime = {
  readonly flushWith: (waitUntil: (promise: Promise<unknown>) => void) => void;
};

function unpredictableRandom(): number {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  return (
    ((present(high, 'high') >>> 5) * 67108864 + (present(low, 'low') >>> 6)) /
    9007199254740992
  );
}

export const roomEnv: RoomServerEnv = {
  clock: wallClock,
  timers: wallTimers,
  createId: () => crypto.randomUUID(),
  random: unpredictableRandom,
  seed: 1n,
};

function createRoomServerClass(
  ensureTelemetry: (env: RoomWorkerEnv) => RoomTelemetryRuntime
) {
  return createRoomServerDurableObject<RoomWorkerEnv>(
    roomEnv,
    ensureTelemetry,
    recordRoomUsageSummary
  );
}

export function createRoomServerWithTelemetry() {
  return createRoomServerClass((env) =>
    ensureRoomTelemetry(env, roomEnv.createId, createGlobalHttpClient())
  );
}
