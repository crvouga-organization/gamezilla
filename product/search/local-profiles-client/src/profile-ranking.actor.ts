import { actorEntry } from '@platform/actor-shared/actor';
import { createAppModeration } from '@product/moderation-shared/policy';
import { completeOrder } from './profile-order';
import { rankingContract } from './profile-ranking';

export default actorEntry({
  ...rankingContract,
  create:
    () =>
    ({ rows, query, rules, limit }) => {
      const policy = createAppModeration(
        rules.map((name) => ({ kind: 'username', name, sinceMs: 0 }))
      );
      return completeOrder(rows, query, policy, limit);
    },
  transferOutput: (order) =>
    order.buffer instanceof ArrayBuffer ? [order.buffer] : [],
});
