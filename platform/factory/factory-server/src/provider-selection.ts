const GROUPS = ['tracker', 'pause', 'host', 'pipelines', 'settings'] as const;

export type Group = (typeof GROUPS)[number];
export type Selection = Readonly<Record<Group, string>>;

const isGroup = (value: string): value is Group =>
  GROUPS.some((group) => group === value);

export function parseSelection(
  text: string | undefined,
  providers: readonly string[],
  fallback: string
): Selection {
  const chosen = new Map<Group, string>();
  for (const pair of (text ?? '').split(',').filter((part) => part.trim())) {
    const [group = '', provider = ''] = pair
      .split('=')
      .map((part) => part.trim());
    const known = providers.includes(provider);
    if (group === 'all' && known) {
      for (const each of GROUPS) chosen.set(each, provider);
      continue;
    }
    if (!isGroup(group) || !known)
      throw new Error(
        `FACTORY_PROVIDERS takes ${GROUPS.join('|')}|all=${providers.join('|')}, not "${pair.trim()}"`
      );
    chosen.set(group, provider);
  }
  const of = (group: Group): string => chosen.get(group) ?? fallback;
  return {
    tracker: of('tracker'),
    pause: of('pause'),
    host: of('host'),
    pipelines: of('pipelines'),
    settings: of('settings'),
  };
}
