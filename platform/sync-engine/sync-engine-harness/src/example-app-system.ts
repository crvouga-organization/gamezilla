import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type { SyncArgs } from './args';
import { arbSyncArgs } from './args';
import type { SyncAction } from './device-actions';
import { SYNC_TARGET_ACTIONS } from './device-actions';
import { exampleApp } from './example-app-app';
import { FAULT_PROFILE_NAMES, FAULT_PROFILES } from './fault-profiles';
import { DST_FAULTS } from './faults';
import { toKernelFaults } from './network';
import { foldersOnlyQuery, notesOnlyQuery } from './queries';
import type { SyncApp } from './scenario-app';
import { createSyncHarness, syncVirtual } from './scenario-boot';
import { partitioned, pending } from './sync-observations';
import { SYNC_PROPERTY_DEFS } from './sync-properties';
import type { SyncWorld } from './sync-writes';
import { openRecord } from './sync-writes';

const EXAMPLE_DST_FAULTS_HOST = 'virtual-dst-faults';

export function faultProfileRuntime(name: string): string {
  return `virtual-profile-${name}`;
}

const RUNTIMES = [
  defineRuntime({
    default: true,
    name: 'virtual',
    create: () => syncVirtual(),
  }),
  defineRuntime({
    name: EXAMPLE_DST_FAULTS_HOST,
    create: () => syncVirtual(toKernelFaults(DST_FAULTS)),
  }),
  ...FAULT_PROFILE_NAMES.map((name) =>
    defineRuntime({
      name: faultProfileRuntime(name),
      create: () => syncVirtual(toKernelFaults(FAULT_PROFILES[name].wire)),
    })
  ),
];

export type SyncParts = {
  readonly app?: SyncApp;
  readonly actions?: readonly SyncAction[];
};

const FOLDERS = { name: foldersOnlyQuery.name, params: {} };

const NOTES = { name: notesOnlyQuery.name, params: {} };

export function syncSystem(name: string, parts: SyncParts, kernelOnly = false) {
  return defineSystem<SyncWorld, SyncArgs>({
    name,
    args: {
      rowImageFanout: true,
      liveResendOnReconnect: false,
      clientCount: 2,
      atAppPace: !kernelOnly,
      alsoOpenFolders: !kernelOnly,
    },
    observe: (s) => ({
      clients: [...s.clients.values()].map((c) => [c.id, c.connection()]),
      partitions: partitioned(s),
      pending: pending(s),
    }),
    sample: () =>
      gen(
        fc
          .tuple(arbSyncArgs(), fc.boolean(), fc.boolean())
          .map(([args, atAppPace, asksApart]) => ({
            ...args,
            atAppPace,
            ...(asksApart && !kernelOnly ? { sessionQuery: NOTES } : {}),
          }))
      ),
    runtimes: RUNTIMES,
    create: async (session, args) => {
      const { app = exampleApp } = parts;
      const alsoOpen = args.alsoOpenFolders === false ? [] : [FOLDERS];
      const harness = await createSyncHarness(
        session,
        { ...app, pack: { ...app.pack, alsoOpen } },
        args,
        { localWorkKeepsUp: !kernelOnly }
      );
      return Object.assign(harness, {
        record: openRecord(),
      });
    },
    actions: parts.actions ?? SYNC_TARGET_ACTIONS,
    properties: kernelOnly
      ? SYNC_PROPERTY_DEFS
      : SYNC_PROPERTY_DEFS.filter(({ name }) => name !== 'staysInSync'),
  });
}

export const exampleSystem = syncSystem('sync.example', {}, true);
