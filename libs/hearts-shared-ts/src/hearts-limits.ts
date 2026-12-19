import { type HeartsRulesConfig, targetScore } from './hearts-variants';
export function scoreLimit(rules: HeartsRulesConfig): number {
  return rules.target ?? targetScore(rules.format);
}

export function cardsPerPass(rules: HeartsRulesConfig): number {
  return rules.passCount ?? 3;
}
