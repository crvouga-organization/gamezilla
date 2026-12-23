import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import type {
  CatalogAction,
  CatalogProperty,
} from '@pkgs/harness-root-shared-ts/effect';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { OpenRoomHarnessArgs } from './api';
import type { RoomArgs } from './args';
import { createRoomHarnessRuntime } from './create-room-harness';
import type { RoomHarness } from './harness';
import {
  connected,
  crashedIds,
  heldClients,
  invariants,
  serverCrashed,
  staysInSync,
} from './observations';
import {
  domainAction,
  LIBRARY_ACTIONS,
  SCRIPTED_ACTIONS,
} from './room-actions';
import type { RoomApp } from './scenario-app';

const HARNESS_START_MS = 1_700_000_000_000;

export function roomVirtual() {
  return virtualTimeRuntime({ startTime: HARNESS_START_MS });
}

export const ROOM_VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: roomVirtual,
});

export type BootRoomOpts = Omit<
  OpenRoomHarnessArgs<RoomState, RoomCommandPayload, RoomEvent>,
  'session' | 'module' | 'mildFaults' | 'delivery'
>;

export async function bootRoomHarness(
  session: Session,
  app: RoomApp,
  args: RoomArgs,
  opts?: BootRoomOpts
): Promise<RoomHarness> {
  const kit = await createRoomHarnessRuntime({
    ...opts,
    session,
    module: app.module,
    mildFaults: args.mildFaults,
    delivery: 'socket',
  });
  for (let i = 0; i < args.clientCount; i += 1) {
    await kit.addClient({ id: `c${String(i)}` });
  }
  if (!Reflect.set(session, 'waitForIdle', () => kit.drain())) {
    throw new TypeError('bootRoomHarness: session.waitForIdle is not writable');
  }
  return {
    session,
    app,
    kit,
    clients: kit.clients,
    server: kit.server,
  } satisfies RoomHarness;
}

function roomLibraryActions(app: RoomApp): CatalogAction<RoomHarness>[] {
  return [domainAction(app), ...LIBRARY_ACTIONS, ...SCRIPTED_ACTIONS];
}

export const ROOM_LIBRARY_PROPERTIES: readonly CatalogProperty<RoomHarness>[] =
  [invariants, staysInSync];

export function roomSystemCatalog(app: RoomApp): {
  readonly observe: (s: RoomHarness) => Record<string, unknown>;
  readonly runtimes: readonly [typeof ROOM_VIRTUAL_RUNTIME];
  readonly actions: CatalogAction<RoomHarness>[];
  readonly properties: readonly CatalogProperty<RoomHarness>[];
} {
  return {
    observe: (s) => ({
      connected: connected(s),
      crashed: crashedIds(s),
      held: heldClients(s),
      serverDown: serverCrashed(s),
    }),
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    actions: roomLibraryActions(app),
    properties: ROOM_LIBRARY_PROPERTIES,
  };
}
