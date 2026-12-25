import { scriptLifecycle } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import type { WorldLifecycle } from '@pkgs/gherkin-shared-ts/registry';
import {
  defineParameterType,
  setWorld,
  stepsFor,
} from '@pkgs/gherkin-shared-ts/registry';
import { registerTestCrashHandler } from '@pkgs/matchmaking-root-harness-ts/crash-handler';
import { requestArrivesAgain } from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import type { MatchmakingWorld } from '@pkgs/matchmaking-root-harness-ts/matchmaking-world';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';
import type { CurrentSearch } from '@pkgs/matchmaking-root-shared-ts/identity';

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
