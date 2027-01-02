type StartupModules = Readonly<Record<string, number>>;

const SMALLEST_LISTED = 500;
const MOST_LISTED = 15;

const moduleName = (id: string): string =>
  id.slice(Math.max(0, id.lastIndexOf('node_modules/')));

function keptModules(map: unknown): StartupModules {
  const modules: unknown =
    typeof map === 'object' && map !== null
      ? Reflect.get(map, 'modules')
      : undefined;
  if (typeof modules !== 'object' || modules === null) return {};
  return Object.fromEntries(
    Object.entries(modules).map(([id, bytes]) => [
      moduleName(id),
      Number(bytes),
    ])
  );
}

/** The bytes each source file adds to startup code, before minifying. */
export function startupModules(maps: readonly unknown[]): StartupModules {
  const all = maps.flatMap((map) => Object.entries(keptModules(map)));
  return Object.fromEntries(
    all
      .filter(([, bytes]) => bytes >= SMALLEST_LISTED)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
  );
}

/** Names the source files that put the most new code into startup. */
export function startupGrowth(
  recorded: StartupModules,
  current: StartupModules
): readonly string[] {
  return Object.entries(current)
    .map(([module, bytes]) => ({
      module,
      added: bytes - (recorded[module] ?? 0),
      isNew: recorded[module] === undefined,
    }))
    .filter(({ added }) => added > 0)
    .toSorted((a, b) => b.added - a.added)
    .slice(0, MOST_LISTED)
    .map(
      ({ module, added, isNew }) =>
        `  +${added} ${module}${isNew ? ' (new to startup)' : ''}`
    );
}
