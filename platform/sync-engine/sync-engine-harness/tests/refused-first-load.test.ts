import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { HTTP_FAULTS } from '@platform/sync-engine-harness/catalog';
import type { HarnessHttpFault } from '@platform/sync-engine-harness/edge-faults';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';

const strikesLoads = (fault: HarnessHttpFault): boolean =>
  'route' in fault ? fault.route === 'query' : fault.kind.includes('Query');

const troubles: readonly (readonly [string, ScenarioStep])[] = [
  [
    'refreshUnavailable',
    { action: 'auth', args: ['c1', 'refreshUnavailable'] },
  ],
  ...HTTP_FAULTS.filter(strikesLoads).map(
    (fault) =>
      [
        'variant' in fault ? `${fault.kind} ${fault.variant}` : fault.kind,
        { action: 'armHttpFault', args: ['c1', fault] },
      ] as const
  ),
];

// regression: refused-lookup-waits-for-reconcile
test.each(troubles)(
  'a device that starts empty gets its lists by itself after %s',
  async (_name, trouble) => {
    const { commands, failure, features } = await replayScenario(
      SYNC_TARGET,
      {
        target: SYNC_TARGET.id,
        fidelity: 'in-process',
        seed: 24,
        input: {
          atAppPace: true,
          clientCount: 2,
          liveResendOnReconnect: false,
          rowImageFanout: false,
        },
        network: null,
        decisions: null,
        steps: [
          trouble,
          { action: 'clearLocalData', args: ['c1'] },
          {
            action: 'server',
            args: [
              {
                name: 'insertCatalogNoteSilent',
                args: { noteId: 'n0', body: 'news' },
              },
            ],
          },
        ],
      },
      null
    );
    expect(failure?.message ?? null).toBeNull();
    expect(commands.applied).toBe(3);
    expect(features).toContain(`fired:${trouble.action}`);
  }
);
