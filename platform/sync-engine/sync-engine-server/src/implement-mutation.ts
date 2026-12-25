import type {
  Authorize,
  Execute,
  MutationExecutor,
} from '@platform/sync-engine-results-shared/mutation-executor';
import type { ServerMutation } from '@platform/sync-engine-shared/mutations-types';

export type MutationImplementation<A, R> = {
  readonly authorize?: Authorize<A>;
  readonly execute: Execute<A, R>;
};

export function implementMutation<N extends string, A, R>(
  contract: ServerMutation<N, A, R>,
  implementation: MutationImplementation<NoInfer<A>, NoInfer<R>>
): MutationExecutor<A, R> {
  return { contract, ...implementation };
}
