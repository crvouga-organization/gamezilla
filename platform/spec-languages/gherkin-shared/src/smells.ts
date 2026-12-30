import type { SpecFeature, SpecScenario } from './parse';
import { domainOf } from './tags';

export type SmellOptions = {
  readonly maxSteps: number;
  readonly maxActions: number;
  readonly journeyDomains: ReadonlySet<string>;
  readonly suspectWords: readonly string[];
};

function scenarioSmells(
  feature: SpecFeature,
  scenario: SpecScenario,
  opts: SmellOptions,
  suspect: RegExp | null
): string[] {
  const where = `${feature.uri}:${String(scenario.line)}: scenario "${scenario.name}"`;
  const smells: string[] = [];
  const types = scenario.steps.map((step) => step.type);
  if (scenario.steps.length > opts.maxSteps) {
    smells.push(
      `${where} has ${String(scenario.steps.length)} steps (over ${String(opts.maxSteps)}); lift the steps to intent or split it`
    );
  }
  const actions = types.filter((type) => type === 'Action').length;
  if (actions > opts.maxActions) {
    smells.push(
      `${where} has ${String(actions)} When steps (over ${String(opts.maxActions)}); one event per scenario`
    );
  }
  const domain = domainOf(scenario.tags);
  const journey = domain !== null && opts.journeyDomains.has(domain);
  const chained = types.some(
    (type, i) => i > 0 && type === 'Action' && types[i - 1] === 'Outcome'
  );
  if (chained && !journey) {
    smells.push(
      `${where} acts again after a Then; that is usually one scenario per rule`
    );
  }
  if (suspect !== null) {
    for (const step of scenario.steps) {
      const hit = suspect.exec(step.text);
      if (hit !== null) {
        smells.push(
          `${feature.uri}:${String(step.line)}: step "${step.text}" mentions "${hit[1] ?? ''}"; say what a person observes instead`
        );
      }
    }
  }
  return smells;
}

export function specSmells(
  features: readonly SpecFeature[],
  opts: SmellOptions
): readonly string[] {
  const suspect =
    opts.suspectWords.length === 0
      ? null
      : new RegExp(`\\b(${opts.suspectWords.join('|')})\\b`, 'i');
  const smells: string[] = [];
  for (const feature of features) {
    if (feature.description.trim() === '') {
      smells.push(
        `${feature.uri}: feature "${feature.name}" has no description; say why the capability matters`
      );
    }
    for (const scenario of feature.scenarios) {
      smells.push(...scenarioSmells(feature, scenario, opts, suspect));
    }
  }
  return [...new Set(smells)];
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'to',
  'of',
  'and',
  'as',
  'his',
  'her',
  'their',
  'them',
  'themselves',
  'has',
  'have',
  'that',
  'this',
  'it',
  'its',
]);

const FILLER = new Set([
  '_',
  'again',
  'still',
  'own',
  'open',
  'now',
  'then',
  'already',
  'just',
  'also',
  'back',
  'can',
  'could',
  'will',
  'would',
  'be',
  'been',
  'being',
  'do',
  'does',
  'did',
  'in',
  'on',
  'at',
  'for',
  'with',
  'from',
  'by',
  'up',
]);

const NEGATION = new Set([
  'not',
  'no',
  'never',
  'nobody',
  'nothing',
  'cannot',
  'without',
]);

function stem(token: string): string {
  if (token.startsWith('parameter_')) return token;
  if (token.length <= 3) return token;
  return token
    .replace(/ies$/, 'y')
    .replace(/(ing|ed|es)$/, '')
    .replace(/s$/, '');
}

export function normalizeStepText(text: string): readonly string[] {
  return text
    .toLowerCase()
    .replace(
      /\{([^}]*)\}/g,
      (_match, type: string) => ` parameter_${type || 'any'} `
    )
    .replace(/\bat once\b/g, ' immediately ')
    .replace(
      /\b(?:is|are)\s+(?:(?:not|still|already|now|yet|currently)\s+)*[a-z]+?(ing|ed)\b/g,
      (phrase, aspect: string) =>
        `${phrase} aspect_${aspect === 'ing' ? 'pending' : 'complete'}`
    )
    .replace(/'s\b/g, '')
    .replace(/[^a-z0-9_ ]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token))
    .map(stem);
}

function multisetDifference(
  a: readonly string[],
  b: readonly string[]
): string[] {
  const counts = new Map<string, number>();
  for (const token of a) counts.set(token, (counts.get(token) ?? 0) + 1);
  for (const token of b) counts.set(token, (counts.get(token) ?? 0) - 1);
  const out: string[] = [];
  for (const [token, n] of counts) {
    for (let i = 0; i < Math.abs(n); i++) out.push(token);
  }
  return out;
}

function negated(tokens: readonly string[]): boolean {
  return tokens.some((token) => NEGATION.has(token));
}

export function sameBehavior(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (negated(a) !== negated(b)) return false;
  const arity = (tokens: readonly string[]) =>
    tokens.filter((t) => t === '_' || t.startsWith('parameter_')).length;
  if (arity(a) !== arity(b)) return false;
  const diff = multisetDifference(a, b);
  return diff.every((token) => FILLER.has(token));
}

export type NearDuplicate<T> = {
  readonly a: T;
  readonly b: T;
};

export function nearDuplicates<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  kindOf: (item: T) => string = () => ''
): readonly NearDuplicate<T>[] {
  const tokens = items.map((item) => normalizeStepText(textOf(item)));
  const out: NearDuplicate<T>[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a === undefined || b === undefined) continue;
      if (textOf(a) === textOf(b) || kindOf(a) !== kindOf(b)) continue;
      if (sameBehavior(tokens[i] ?? [], tokens[j] ?? [])) out.push({ a, b });
    }
  }
  return out;
}
