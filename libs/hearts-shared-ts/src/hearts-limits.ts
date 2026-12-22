import {
  type HeartsRulesConfig,
  targetScore,
  tiesPlayOn,
} from './hearts-variants';
export function scoreLimit(rules: HeartsRulesConfig): number {
  return rules.target ?? targetScore(rules.format);
}

export function limitReached(
  scores: readonly number[],
  rules: HeartsRulesConfig
): boolean {
  return scores.some((score) => score >= scoreLimit(rules));
}

export function playsOnTied(
  scores: readonly number[],
  rules: HeartsRulesConfig
): boolean {
  const lowest = Math.min(...scores);
  return (
    tiesPlayOn(rules) && scores.filter((score) => score === lowest).length > 1
  );
}

export function cardsPerPass(rules: HeartsRulesConfig): number {
  return rules.passCount ?? 3;
}
