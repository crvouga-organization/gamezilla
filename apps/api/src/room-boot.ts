// @io-wall-ok random

import type { RoomNamespace } from '@libs/app-root-shared-ts/env';
import { createRoomServerDurableObject } from '@libs/room-app-server-ts/create-room-server-durable-object';
import type { RoomServerEnv } from '@libs/room-app-shared-ts/room-server-env';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { ensureRoomTelemetry } from './worker-telemetry';

export type RoomWorkerEnv = {
  readonly ROOM?: RoomNamespace;
  readonly PUBSUB_HUB?: RoomNamespace;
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

const roomEnv: RoomServerEnv = {
  clock: wallClock,
  timers: wallTimers,
  createId: () => crypto.randomUUID(),
  random: unpredictableRandom,
  seed: 1n,
};

function createRoomServerClass(
  ensureTelemetry: (env: RoomWorkerEnv) => RoomTelemetryRuntime
) {
  return createRoomServerDurableObject<RoomWorkerEnv>(roomEnv, ensureTelemetry);
}

export function createRoomServerWithTelemetry() {
  return createRoomServerClass((env) =>
    ensureRoomTelemetry(
      env,
      () => crypto.randomUUID(),
      createGlobalHttpClient()
    )
  );
}
