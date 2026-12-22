export type HeartsFormat = 'classic' | 'quick' | 'single' | 'spot';
type HeartsMoonRule = 'add' | 'sub' | 'choice';
type HeartsPassingRule = 'cycle' | 'none';
type HeartsBreakingRule = 'standard' | 'qbreaks' | 't1points' | 'open';

export type HeartsRulesConfig = {
  readonly target?: number | undefined;
  readonly passCount?: number | undefined;
  readonly format: HeartsFormat;
  readonly jackOfDiamonds: boolean;
  readonly moon: HeartsMoonRule;
  readonly shootTheSun: boolean;
  readonly rotateLead?: boolean;
  readonly passing: HeartsPassingRule;
  readonly breaking: HeartsBreakingRule;
};

export const DEFAULT_HEARTS_RULES: HeartsRulesConfig = {
  format: 'classic',
  jackOfDiamonds: false,
  moon: 'add',
  shootTheSun: false,
  passing: 'cycle',
  breaking: 'standard',
};

export const MATCHED_HEARTS_RULES: HeartsRulesConfig = {
  ...DEFAULT_HEARTS_RULES,
  passing: 'none',
  rotateLead: true,
};

const MATCH_TARGET = 100;
export const JACK_OF_DIAMONDS_BONUS = -10;

const TARGETS: Readonly<Record<HeartsFormat, number>> = {
  classic: MATCH_TARGET,
  quick: 50,
  single: MATCH_TARGET,
  spot: 500,
};

function isHeartsFormat(value: string): value is HeartsFormat {
  return Object.hasOwn(TARGETS, value);
}

export function targetScore(format: HeartsFormat = 'classic'): number {
  return TARGETS[format];
}

export function rulesEqual(
  a: HeartsRulesConfig,
  b: HeartsRulesConfig
): boolean {
  return encodeHeartsRules(a) === encodeHeartsRules(b);
}

export function tiesPlayOn(rules: HeartsRulesConfig): boolean {
  return rulesEqual(rules, MATCHED_HEARTS_RULES);
}

export function canScoreNegative(rules: HeartsRulesConfig): boolean {
  return rules.jackOfDiamonds || rules.moon !== 'add';
}

const MOON_TOKENS: Readonly<Record<HeartsMoonRule, string>> = {
  add: '',
  sub: 'msub',
  choice: 'mchoice',
};

const BREAKING_TOKENS: Readonly<Record<HeartsBreakingRule, string>> = {
  standard: '',
  qbreaks: 'qb',
  t1points: 't1',
  open: 'open',
};

function addLimits(rules: HeartsRulesConfig, tokens: string[]) {
  if (rules.target !== undefined) tokens.push('g' + String(rules.target));
  if ((rules.passCount ?? 3) !== 3) tokens.push('p' + String(rules.passCount));
}

export function encodeHeartsRules(rules: HeartsRulesConfig): string {
  const tokens: string[] = [];
  if (rules.format !== 'classic') tokens.push(rules.format);
  addLimits(rules, tokens);

  if (rules.jackOfDiamonds) tokens.push('jd');
  const moon = MOON_TOKENS[rules.moon];
  if (moon !== '') tokens.push(moon);
  if (rules.shootTheSun) tokens.push('sun');
  if (rules.passing === 'none') tokens.push('np');
  if (rules.rotateLead) tokens.push('rot');
  const breaking = BREAKING_TOKENS[rules.breaking];
  if (breaking !== '') tokens.push(breaking);
  return tokens.join('.');
}

const RULE_TOKENS: Readonly<
  Record<string, (rules: HeartsRulesConfig) => HeartsRulesConfig>
> = {
  quick: (r) => ({ ...r, format: 'quick' }),
  single: (r) => ({ ...r, format: 'single' }),
  spot: (r) => ({ ...r, format: 'spot' }),
  jd: (r) => ({ ...r, jackOfDiamonds: true }),
  msub: (r) => ({ ...r, moon: 'sub' }),
  mchoice: (r) => ({ ...r, moon: 'choice' }),
  sun: (r) => ({ ...r, shootTheSun: true }),
  rot: (r) => ({ ...r, rotateLead: true }),
  np: (r) => ({ ...r, passing: 'none' }),
  qb: (r) => ({ ...r, breaking: 'qbreaks' }),
  t1: (r) => ({ ...r, breaking: 't1points' }),
  open: (r) => ({ ...r, breaking: 'open' }),
};

function numericRule(
  rules: HeartsRulesConfig,
  tag: string
): HeartsRulesConfig | null {
  if (/^p[124]$/.test(tag))
    return { ...rules, passCount: Number(tag.slice(1)) };
  if (/^g[1-9][0-9]{0,2}$/.test(tag) && rules.format !== 'single')
    return { ...rules, target: Number(tag.slice(1)) };
  return null;
}

export function parseHeartsRules(tag: string): HeartsRulesConfig | null {
  if (tag === '') return null;
  let parsed = DEFAULT_HEARTS_RULES;
  for (const token of tag.split('.')) {
    if (!Object.hasOwn(RULE_TOKENS, token)) {
      const next = numericRule(parsed, token);
      if (!next) return null;
      parsed = next;
      continue;
    }
    const apply = RULE_TOKENS[token];
    if (apply === undefined) return null;
    parsed = apply(parsed);
  }
  return encodeHeartsRules(parsed) === tag ? parsed : null;
}

const RULE_CHOICES: Readonly<
  Record<string, (rules: HeartsRulesConfig) => HeartsRulesConfig>
> = {
  classic: (r) => ({ ...r, format: 'classic' }),
  quick: (r) => ({ ...r, format: 'quick' }),
  single: (r) => ({ ...r, format: 'single' }),
  spot: (r) => ({ ...r, format: 'spot' }),
  'jd:off': (r) => ({ ...r, jackOfDiamonds: false }),
  'jd:on': (r) => ({ ...r, jackOfDiamonds: true }),
  'moon:add': (r) => ({ ...r, moon: 'add' }),
  'moon:sub': (r) => ({ ...r, moon: 'sub' }),
  'moon:choice': (r) => ({ ...r, moon: 'choice' }),
  'sun:off': (r) => ({ ...r, shootTheSun: false }),
  'sun:on': (r) => ({ ...r, shootTheSun: true }),
  'pass:cycle': (r) => ({ ...r, passing: 'cycle' }),
  'lead:rotate': (r) => ({ ...r, rotateLead: true }),
  'lead:clubs': (r) => ({ ...r, rotateLead: false }),
  'pass:none': (r) => ({ ...r, passing: 'none' }),
  'rules:standard': (r) => ({ ...r, breaking: 'standard' }),
  'rules:qbreaks': (r) => ({ ...r, breaking: 'qbreaks' }),
  'rules:t1points': (r) => ({ ...r, breaking: 't1points' }),
  'rules:open': (r) => ({ ...r, breaking: 'open' }),
};

export function applyHeartsChoice(
  current: HeartsRulesConfig,
  choice: string
): HeartsRulesConfig | null {
  if (choice === 'p3') return { ...current, passCount: undefined };
  if (isHeartsFormat(choice))
    return { ...current, format: choice, target: undefined };
  if (!Object.hasOwn(RULE_CHOICES, choice)) return numericRule(current, choice);
  const apply = RULE_CHOICES[choice];
  return apply === undefined ? null : apply(current);
}
