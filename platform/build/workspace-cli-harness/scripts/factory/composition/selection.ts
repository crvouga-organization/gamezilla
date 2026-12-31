const GROUPS = ['tracker', 'pause', 'host', 'pipelines', 'settings'] as const;
const PROVIDERS = ['github', 'local'] as const;

export type Group = (typeof GROUPS)[number];
export type ProviderName = (typeof PROVIDERS)[number];
export type Selection = Readonly<Record<Group, ProviderName>>;

const isGroup = (value: string): value is Group =>
  GROUPS.some((group) => group === value);
const isProvider = (value: string): value is ProviderName =>
  PROVIDERS.some((provider) => provider === value);

export function parseSelection(text: string | undefined): Selection {
  const chosen = new Map<Group, ProviderName>(
    GROUPS.map((group) => [group, 'github'])
  );
  for (const pair of (text ?? '').split(',').filter((part) => part.trim())) {
    const [group = '', provider = ''] = pair
      .split('=')
      .map((part) => part.trim());
    if (group === 'all' && isProvider(provider)) {
      for (const each of GROUPS) chosen.set(each, provider);
      continue;
    }
    if (!isGroup(group) || !isProvider(provider))
      throw new Error(
        `FACTORY_PROVIDERS takes ${GROUPS.join('|')}|all=${PROVIDERS.join('|')}, not "${pair.trim()}"`
      );
    chosen.set(group, provider);
  }
  const of = (group: Group): ProviderName => chosen.get(group) ?? 'github';
  return {
    tracker: of('tracker'),
    pause: of('pause'),
    host: of('host'),
    pipelines: of('pipelines'),
    settings: of('settings'),
  };
}
