import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import type { WorldLifecycle } from '@platform/gherkin-shared/registry';
import {
  defineParameterType,
  setWorld,
  stepsFor,
} from '@platform/gherkin-shared/registry';
import { registerTestCrashHandler } from '@platform/matchmaking-harness/crash-handler';
import { requestArrivesAgain } from '@platform/matchmaking-harness/matchmaking-actions';
import type { MatchmakingWorld } from '@platform/matchmaking-harness/matchmaking-world';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@platform/matchmaking-harness/system';
import type { CurrentSearch } from '@platform/matchmaking-shared/identity';

export type MatchmakingSteps = {
  readonly s: SystemScript<MatchmakingWorld>;
  readonly disposeCrash: () => void;
  readonly firstWaits: Map<string, string>;
  readonly firstMatches: Map<string, string>;
  readonly awayViews: Map<string, CurrentSearch | null>;
  privateStatus: unknown;
  phase: 'Given' | 'When' | 'Then';
};

export const { Given, When, Then, Step } = stepsFor<MatchmakingSteps>();

defineParameterType({
  name: 'actor',
  regexp: /Alice|Bob|Carol|Dave|Eve/,
  transformer: (name) => name.toLowerCase(),
});

export async function repeatFirst(
  { s }: MatchmakingSteps,
  person: string,
  kind: 'begin' | 'change'
): Promise<void> {
  const back = await s.read(({ ledger }) => {
    const requests = [...ledger.answers.keys()];
    const index = requests.findIndex((id) => {
      const asked = ledger.asked.get(id);
      return asked?.person === person && asked.kind === kind;
    });
    if (index < 0) throw new Error(`no earlier ${kind} request by ${person}`);
    return requests.length - 1 - index;
  });
  await s.apply(requestArrivesAgain, back, 0, 'phone');
}

export function matchmakingLifecycle(
  target: typeof MATCHMAKING_TARGET
): WorldLifecycle<MatchmakingSteps> {
  const lifecycle = scriptLifecycle(
    async ({ testId }): Promise<MatchmakingSteps> => {
      const disposeCrash = registerTestCrashHandler();
      try {
        return {
          s: await target.open(matchmakingSetup(testId)),
          disposeCrash,
          firstWaits: new Map(),
          firstMatches: new Map(),
          awayViews: new Map(),
          privateStatus: undefined,
          phase: 'Given',
        };
      } catch (error) {
        disposeCrash();
        throw error;
      }
    }
  );
  return {
    ...lifecycle,
    record: async (w, step, run) => {
      const keyword = step.keyword.trim();
      if (keyword === 'Given' || keyword === 'When' || keyword === 'Then')
        w.phase = keyword;
      return run();
    },
    dispose: async (w) => {
      try {
        await lifecycle.dispose(w);
      } finally {
        w.disposeCrash();
      }
    },
  };
}

export function useMatchmakingWorld(): void {
  setWorld(matchmakingLifecycle(MATCHMAKING_TARGET));
}
