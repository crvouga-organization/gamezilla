import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import { AUTH_STATUSES, HOLD_TRAFFIC } from './catalog';
import type { HarnessHttpFault } from './edge-faults';
import type { RestartClientOpts } from './lifecycle';
import type { NetState } from './net-effect';
import type { SyncHarness } from './scenario-system';

const HARNESS_AUTH_STATUSES = [...AUTH_STATUSES, 'upgrade_required'] as const;

function narrowTo<T extends string>(
  allowed: readonly T[],
  value: string,
  what: string
): T {
  const found = allowed.find((candidate) => candidate === value);
  if (found === undefined) {
    throw new Error(`sync pin: unknown ${what} '${value}'`);
  }
  return found;
}

export const netSet = defineAction({
  name: 'netSet',
  act: (s: SyncHarness, nodeId: string, traffic: string, state: NetState) => {
    s.net(nodeId, narrowTo(HOLD_TRAFFIC, traffic, 'traffic')).set(state);
  },
});

function netStatePin(
  name: string,
  state: NetState
): Action<SyncHarness, [string, string]> {
  return defineAction({
    name,
    act: (s: SyncHarness, nodeId: string, traffic: string) => {
      s.net(nodeId, narrowTo(HOLD_TRAFFIC, traffic, 'traffic')).set(state);
    },
  });
}

export const resumeNetwork = netStatePin('resumeNetwork', 'ok');
export const partition = netStatePin('partition', 'down');

export const crash = defineAction({
  name: 'crash',
  act: async (s: SyncHarness, nodeId: string) => {
    await s.node(nodeId).crash();
  },
});

export const restart = defineAction({
  name: 'restart',
  act: async (s: SyncHarness, nodeId: string, opts?: RestartClientOpts) => {
    await s.node(nodeId).restart(opts);
  },
});

export const restartWithSchema = defineAction({
  name: 'restartWithSchema',
  act: async (s: SyncHarness, clientId: string, variant: string) => {
    const opts = s.runtime.app.restartOptsForVariant?.(variant) ?? {
      preserveLocalDb: true,
    };
    await s.node(clientId).restart(opts);
  },
});

export const skewClock = defineAction({
  name: 'skewClock',
  act: (s: SyncHarness, nodeId: string, skewMs: number) => {
    s.node(nodeId).skewClock(skewMs);
  },
});

export const httpFault = defineAction({
  name: 'httpFault',
  act: (s: SyncHarness, clientId: string, fault: HarnessHttpFault) => {
    s.node(clientId).httpFault(fault);
  },
});

export const serverPrune = defineAction({
  name: 'serverPrune',
  act: async (s: SyncHarness, olderThanMs: number) => {
    await s.server.pruneArtifacts(olderThanMs);
  },
});

export const auth = defineAction({
  name: 'auth',
  act: async (s: SyncHarness, clientId: string, status: string) => {
    const authStatus = narrowTo(HARNESS_AUTH_STATUSES, status, 'auth status');
    s.node(clientId).auth(authStatus);
    if (authStatus === 'revoked') {
      const client = s.clients.get(clientId);
      if (client !== undefined) await client.disconnect();
    }
  },
});
