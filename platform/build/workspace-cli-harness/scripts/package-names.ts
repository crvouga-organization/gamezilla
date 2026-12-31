import { isDeclaredLanguage, languageOfName } from './languages';

export const CATEGORIES = [
  'client',
  'server',
  'isomorphic',
  'shared',
  'harness',
] as const;
export type Category = (typeof CATEGORIES)[number];

export function layerOf(
  category: unknown
): Exclude<Category, 'isomorphic'> | undefined {
  if (!isCategory(category)) return undefined;
  return category === 'isomorphic' ? 'shared' : category;
}

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(CATEGORIES);

function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && CATEGORY_SET.has(value);
}

export type NamedPackage = {
  readonly dir: string;
  readonly name?: unknown;
  readonly category?: unknown;
  readonly language?: unknown;
  readonly game?: unknown;
};

export function packageNameViolations(
  packages: readonly NamedPackage[],
  violations: (pkg: NamedPackage) => readonly string[] = nestedViolations
): readonly string[] {
  const byName = new Map<string, NamedPackage>();
  const out: string[] = [];
  for (const pkg of packages) {
    out.push(...violations(pkg));
    if (typeof pkg.name !== 'string') continue;
    const twin = byName.get(pkg.name);
    if (twin !== undefined)
      out.push(`${pkg.name} is the name of both ${twin.dir} and ${pkg.dir}`);
    byName.set(pkg.name, pkg);
  }
  return out;
}

const NESTED_PATH =
  /^(?:apps|product\/(?!games\/)[a-z0-9-]+|product\/games\/[a-z0-9-]+|platform\/[a-z0-9-]+)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

function nestedViolations(pkg: NamedPackage): string[] {
  const parts = pkg.dir.split('/');
  const [root, context, game] = parts;
  const name = parts.at(-1) ?? '';
  const out: string[] = [];
  if (!NESTED_PATH.test(pkg.dir))
    out.push(`${pkg.dir}: invalid workspace placement`);
  if (pkg.name !== `@${root}/${name}`)
    out.push(`${pkg.dir}: expected package name @${root}/${name}`);
  if (root === 'product' && context === 'games' && pkg.game !== game)
    out.push(`${pkg.dir}: game must be ${game}`);
  return [...out, ...suffixViolations(pkg, root, name)];
}

function suffixViolations(
  pkg: NamedPackage,
  root: string | undefined,
  name: string
) {
  const out: string[] = [];
  const layer = layerOf(pkg.category);
  if (!isDeclaredLanguage(pkg.language) || !layer)
    return [...out, `${pkg.dir}: declare a language and category`];
  const suffix = pkg.language === 'typescript' ? '' : '-' + pkg.language;
  if (root !== 'apps' && !name.endsWith('-' + layer + suffix))
    out.push(`${pkg.dir}: expected suffix -${layer}${suffix}`);
  if (
    root === 'apps' &&
    (suffix ? !name.endsWith(suffix) : languageOfName(name) !== undefined)
  )
    out.push(`${pkg.dir}: incorrect language suffix`);
  return out;
}

const PLATFORM = [
  'auth',
  'app-config',
  'permissions',
  'test-ids',
  'feedback',
  'moderation',
  'product-identity',
  'product-brand',
  'room-app',
  'ui-shell',
  'infra',
  'observatory',
  'game-companion',
  'game-matchmaking',
  'test-console',
] as const;

const SUBS = [
  'account-privacy',
  'game-session',
  'game-puzzle',
  'feature',
  'battleship',
  'billing',
  'chess',
  'connect-four',
  'friends',
  'games',
  'hearts',
  'light-cycles',
  'notifications',
  'numberlink',
  'pong',
  'profile',
  'quoridor',
  'search',
  'sokoban',
  'spaces',
  'user-search',
  'word-tiles',
] as const;

const COMPOSITION_ROOT = 'runtime';

const SHELLS = ['app', 'harness'] as const;

const FAMILIES = [
  ...PLATFORM,
  ...SUBS,
  COMPOSITION_ROOT,
  ...SHELLS,
  'sub',
].sort((a, b) => b.length - a.length);

const PRODUCT_FAMILIES = [
  [/^app-shell-(?:client|harness|server|shared)$/, COMPOSITION_ROOT],
  [/^app-shell-vite-server$/, 'build-tooling'],
  [
    /^(?:command-scenarios|command-server|match-scenarios|journey-scenarios|product-server|question-scenarios|wander-scenarios)-harness$/,
    'integration',
  ],
  [/^app-shell-/, 'feature'],
  [/^app-scenarios-/, COMPOSITION_ROOT],
  [/^app-module-/, 'sub'],
  [/^game-plugins-/, 'games'],
  [/^test-world-/, 'harness'],
] as const;

function startsFamily(name: string, family: string): boolean {
  return name === family || name.startsWith(family + '-');
}

export function familyOf(name: string): string | undefined {
  const [scope, family = ''] = name.split('/');
  if (scope === '@product') {
    const mapped = PRODUCT_FAMILIES.find(([pattern]) => pattern.test(family));
    if (mapped) return mapped[1];
  } else if (scope !== '@libs') return undefined;
  const found = FAMILIES.find((prefix) => startsFamily(family, prefix));
  return found ?? (scope === '@product' ? 'feature' : undefined);
}

export type FamilyRule = {
  readonly forbidden: ReadonlySet<string>;
  readonly why: string;
};

const SHELL_RULE: FamilyRule = {
  forbidden: new Set([...SUBS, COMPOSITION_ROOT]),
  why: "the shell is what a sub's own spec boots; naming a sub here puts every sub in every sub's build graph. Contribute through the SubClient / SubServer fold instead, or declare a port the composition root fills.",
};

const SUB_RULE: FamilyRule = {
  forbidden: new Set([COMPOSITION_ROOT]),
  why: 'a sub must not import the composition root — that inverts the fold and drags every other sub in with it.',
};

export const FAMILY_RULES: ReadonlyMap<string, FamilyRule> = new Map([
  ...SHELLS.map((f) => [f, SHELL_RULE] as const),
  ...[...SUBS, ...PLATFORM].map((f) => [f, SUB_RULE] as const),
  [
    'sub',
    {
      forbidden: new Set([...SUBS, COMPOSITION_ROOT, ...SHELLS]),
      why: 'the manifest algebra is generic over what subs declare; it may not know a product sub, nor the shells that fold them.',
    },
  ],
]);

export function familyMayDependOn(family: string, dependency: string): boolean {
  const rule = FAMILY_RULES.get(family);
  if (rule === undefined) return true;
  return !rule.forbidden.has(dependency);
}
