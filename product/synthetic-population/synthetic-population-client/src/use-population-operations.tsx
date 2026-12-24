import type {
  SyntheticPopulationBulkCommand,
  SyntheticPopulationConfig,
} from '@product/synthetic-population-shared/config';
import {
  commandAllSyntheticUsers,
  commandSyntheticUser,
  configureSyntheticPopulation,
  inspectSyntheticUser,
  replaySyntheticUser,
} from '@product/synthetic-population-shared/population-operations';
import { msg } from '@lingui/core/macro';
import { useTimers } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { ServerMutation } from '@platform/sync-engine-shared/mutations-types';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import {
  type PopulationOperationDeps,
  PopulationOperationError,
  type PopulationOperationFailure,
  runPopulationOperation,
} from './run-population-operation';

export type UserCommand = 'pause' | 'resume' | 'restart' | 'inspect';

const REASONS = {
  offline: msg`You're offline. Connect to the internet, then try again.`,
  not_found: msg`That Synthetic User no longer exists. Refresh and try again.`,
  conflict: msg`The settings changed elsewhere. Refresh and try again.`,
  refused: msg`The change was not accepted. Refresh and try again.`,
  unresolved: msg`The result could not be confirmed. Refresh to see the current state before trying again.`,
  pending: msg`Still working on the server. Refresh later to see whether it finished.`,
  failed: msg`The change could not be made. Refresh and try again.`,
} as const satisfies Record<PopulationOperationFailure, unknown>;

function usePopulationOperationDeps(): PopulationOperationDeps {
  const client = useMutationClient();
  const engine = useSyncEngine();
  const timers = useTimers();
  return {
    mutate: (m, args) => client.mutate(m, args),
    openOperation: (def, selection) => engine.openOperation(def, selection),
    timers,
  };
}

function useExplainedOperation() {
  const deps = usePopulationOperationDeps();
  const { i18n } = useLingui();
  return async <R,>(
    def: ServerMutation<string, unknown, R>,
    args: unknown
  ): Promise<R> => {
    try {
      return await runPopulationOperation(deps, def, args);
    } catch (error) {
      if (!(error instanceof PopulationOperationError)) throw error;
      throw explained(i18n()._(REASONS[error.failure]));
    }
  };
}

export function usePopulationOperations() {
  const run = useExplainedOperation();
  return {
    async configure(config: SyntheticPopulationConfig) {
      const done = await run(configureSyntheticPopulation, config);
      return done.config;
    },
    async commandUser(userId: string, command: UserCommand) {
      if (command === 'inspect') await run(inspectSyntheticUser, { userId });
      else
        await run(commandSyntheticUser, {
          userId,
          command,
        });
    },
    async commandEvery(command: SyntheticPopulationBulkCommand['command']) {
      await run(commandAllSyntheticUsers, {
        command,
      });
    },
    async replay(userId: string) {
      await run(replaySyntheticUser, { userId });
    },
  };
}
