import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { Domain } from '@platform/deterministic-scenario-shared/taxonomy';

export type Findings<Rule extends string> = {
  readonly broken: Map<Rule, string>;
  readonly checked: Set<string>;
};

export function noFindings<Rule extends string>(): Findings<Rule> {
  return { broken: new Map(), checked: new Set() };
}

export function breakRule<Rule extends string>(
  { broken }: Findings<Rule>,
  rule: Rule,
  evidence: string
): void {
  if (!broken.has(rule)) broken.set(rule, evidence);
}

type KeptContract<S, Rule extends string> = Pick<
  SystemInvariant<S>,
  | 'id'
  | 'contract'
  | 'severity'
  | 'scope'
  | 'evidence'
  | 'guarantee'
  | 'trust'
  | 'basis'
> & { readonly rule: Rule; readonly timing: 'step' | 'settled' };

function isFirstOfStep(checked: Set<string>, id: string): boolean {
  const isFirst = checked.size === 0 || checked.has(id);
  if (isFirst) checked.clear();
  checked.add(id);
  return isFirst;
}

export function keptContracts<S, Rule extends string>(
  how: {
    readonly domain?: Domain;
    readonly findingsOf: (surface: S) => Findings<Rule>;
    readonly judge: (surface: S) => void | Promise<void>;
  },
  contracts: readonly KeptContract<S, Rule>[]
): readonly SystemInvariant<S>[] {
  return contracts.map(({ rule, ...spec }) => ({
    ...spec,
    domain: how.domain ?? 'persistence',
    needs: ['virtualTime'],
    check: async ({ surface }) => {
      const findings = how.findingsOf(surface);
      if (spec.timing === 'step' && isFirstOfStep(findings.checked, spec.id))
        await how.judge(surface);
      const evidence = findings.broken.get(rule);
      if (evidence !== undefined)
        throw new BrokenContract(spec.contract, evidence);
    },
  }));
}
