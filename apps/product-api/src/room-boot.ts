// @io-wall-ok random

import type { RoomNamespace } from '@product/app-shared/env';
import { createRoomServerDurableObject } from '@product/room-app-server/create-room-server-durable-object';
import type { RoomServerEnv } from '@product/room-app-shared/room-server-env';
import { present } from '@platform/assert-shared/present';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { ensureRoomTelemetry } from './worker-telemetry';

export type RoomWorkerEnv = {
  readonly ROOM?: RoomNamespace;
  readonly PUBSUB_HUB?: RoomNamespace;
  readonly BUILD_SHA?: string;
  readonly OBSERVABILITY_COLLECTOR_TOKEN?: string;
  readonly OBSERVABILITY_COLLECTOR_URL?: string;
  readonly OBSERVABILITY_LOGS_URL?: string;
  readonly OBSERVABILITY_METRICS_URL?: string;
  readonly OBSERVABILITY_COLLECTOR_USER?: string;
  readonly OBSERVABILITY_ENABLED?: string;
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
