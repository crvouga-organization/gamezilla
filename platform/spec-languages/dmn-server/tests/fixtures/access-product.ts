import type {
  DecisionInput,
  DecisionOutput,
} from '@platform/dmn-shared/evaluate';
import type { DecisionLayer } from '@platform/dmn-shared/registry';

export type Facts = {
  readonly identity: string;
  readonly capability: string;
  readonly playsToday: number;
};

export type Policy = { readonly dailyPlays: number };

export const SHIPPED: Policy = { dailyPlays: 20 };

export function can(policy: Policy, facts: Facts): DecisionOutput {
  if (facts.identity === 'subscriber')
    return { decision: 'allow', reason: 'none' };
  if (facts.capability === 'game.play') {
    return facts.playsToday < policy.dailyPlays
      ? { decision: 'allow', reason: 'none' }
      : { decision: 'deny', reason: 'limit reached' };
  }
  if (facts.identity === 'guest') {
    return { decision: 'deny', reason: 'requires account' };
  }
  return facts.capability === 'game.save'
    ? { decision: 'allow', reason: 'none' }
    : { decision: 'deny', reason: 'upgrade' };
}

export function serverOperation(policy: Policy, facts: Facts): 'done' {
  if (can(policy, facts)['decision'] !== 'allow') {
    throw new Error(`refused: ${facts.capability}`);
  }
  return 'done';
}

export function factsOf(input: DecisionInput): Facts {
  return {
    identity: String(input['identity']),
    capability: String(input['capability']),
    playsToday: Number(input['plays today']),
  };
}

export function applicationLayer(policy: Policy): DecisionLayer {
  return { decide: (input) => can(policy, factsOf(input)) };
}

export function serverLayer(
  operation: (facts: Facts) => 'done'
): DecisionLayer {
  return {
    observes: ['decision'],
    decide: (input) => {
      try {
        operation(factsOf(input));
        return { decision: 'allow' };
      } catch {
        return { decision: 'deny' };
      }
    },
  };
}

export function clientLayer(policy: Policy): DecisionLayer {
  return {
    observes: ['decision'],
    applies: (input) => input['capability'] !== 'game.play',
    decide: (input) => {
      const enabled = can(policy, factsOf(input))['decision'] === 'allow';
      return { decision: enabled ? 'allow' : 'deny' };
    },
  };
}
