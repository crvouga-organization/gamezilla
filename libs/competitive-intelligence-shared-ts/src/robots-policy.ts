type Rule = { readonly allow: boolean; readonly pattern: string };
type Group = {
  readonly agents: string[];
  readonly rules: Rule[];
  readonly delays: number[];
};

export const RESEARCH_AGENTS: readonly string[] = [
  'productresearch',
  'claudebot',
  'claude-web',
  'claude-user',
  'anthropic-ai',
];
export const VISITOR_AGENTS: readonly string[] = ['productresearch'];
const MAX_CRAWL_DELAY_SECONDS = 60;

type Directive = { readonly field: string; readonly value: string };

function directives(text: string): Directive[] {
  return text.split(/\r?\n/).flatMap((raw) => {
    const line = raw.replace(/#.*$/, '').trim();
    const split = line.indexOf(':');
    if (split < 0) return [];
    return [
      {
        field: line.slice(0, split).trim().toLowerCase(),
        value: line.slice(split + 1).trim(),
      },
    ];
  });
}

function addRule(group: Group, { field, value }: Directive): void {
  if (field === 'crawl-delay' && Number.isFinite(Number(value)))
    group.delays.push(Number(value));
  if (value !== '' && (field === 'allow' || field === 'disallow'))
    group.rules.push({ allow: field === 'allow', pattern: value });
}

function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let naming = false;
  for (const directive of directives(text)) {
    const last = groups.at(-1);
    if (directive.field !== 'user-agent') {
      naming = false;
      if (last !== undefined) addRule(last, directive);
      continue;
    }
    const agent = directive.value.toLowerCase();
    if (naming && last !== undefined) last.agents.push(agent);
    else groups.push({ agents: [agent], rules: [], delays: [] });
    naming = true;
  }
  return groups;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split('*')
    .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}${anchored ? '$' : ''}`).test(path);
}

function applicableGroups(robots: string, agents: readonly string[]): Group[] {
  const groups = parseGroups(robots);
  const named = groups.filter((group) =>
    group.agents.some((agent) => agents.includes(agent))
  );
  return named.length > 0
    ? named
    : groups.filter((group) => group.agents.includes('*'));
}

export function crawlDelayMs(
  robots: string,
  agents: readonly string[] = RESEARCH_AGENTS
): number {
  const delays = applicableGroups(robots, agents).flatMap(
    (group) => group.delays
  );
  return Math.min(Math.max(0, ...delays), MAX_CRAWL_DELAY_SECONDS) * 1000;
}

export function robotsAllows(
  robots: string,
  url: string,
  agents: readonly string[] = RESEARCH_AGENTS
): boolean {
  const { pathname, search } = new URL(url);
  const path = `${pathname}${search}`;
  const hits = applicableGroups(robots, agents)
    .flatMap((group) => group.rules)
    .filter((rule) => matches(rule.pattern, path))
    .sort(
      (a, b) =>
        b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow)
    );
  return hits[0]?.allow ?? true;
}
