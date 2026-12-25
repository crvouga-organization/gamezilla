import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import type { SyncHarness } from './scenario-system';
import { inSync, partitioned, quiet } from './sync-observations';

const invariantsHold = defineProperty({
  name: 'invariants',
  check: async (s: SyncHarness) => {
    const broken = await s.runtime.kit.checkInvariants();
    if (broken !== null)
      throw new BrokenContract(broken.invariant, broken.detail);
  },
});

const staysInSync = defineProperty({
  name: 'staysInSync',
  check: async (s: SyncHarness) => {
    if (!quiet(s) || partitioned(s).length > 0) return;
    for (const client of s.clients.values()) {
      if (client.connection() === 'disconnected') return;
    }
    if (!(await inSync(s))) {
      throw new Error('quiet and healed but not inSync');
    }
  },
});

export const SYNC_PROPERTY_DEFS = [invariantsHold, staysInSync] as const;
