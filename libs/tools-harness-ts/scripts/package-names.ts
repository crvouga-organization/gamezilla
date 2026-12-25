import {
  isDeclaredLanguage,
  LANGUAGES,
  type Language,
  languageOfName,
  NEUTRAL,
  withoutLanguageSuffix,
} from './languages';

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

const RUNTIME_SUFFIX: Readonly<Record<string, Category>> = {
  client: 'client',
  server: 'server',
  shared: 'isomorphic',
  harness: 'harness',
};

export function categoryOfName(name: string): Category | undefined {
  const last = withoutLanguageSuffix(name).split('/').pop() ?? '';
  if (name.startsWith('@apps/') && last.endsWith('-api')) return 'server';
  const suffix = last.match(/(?:^|-)(client|server|shared|harness)$/)?.[1];
  return suffix === undefined ? undefined : RUNTIME_SUFFIX[suffix];
}

function runtimeSuffix(category: Category): string {
  return `-${category === 'isomorphic' ? 'shared' : category}`;
}

const NAME = /^@(apps|libs|pkgs)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

function suffixOf(language: Language): string {
  return `-${LANGUAGES[language].suffix}`;
}

function languageViolation(name: string, language: unknown): string | null {
  if (!isDeclaredLanguage(language)) return null;
  const spelled = languageOfName(name);
  if (language === NEUTRAL)
    return spelled === undefined
      ? null
      : `${name} is language-neutral, so its name ends in no language suffix (not ${suffixOf(spelled)})`;
  if (spelled === language) return null;
  if (spelled !== undefined)
    return `${name} is ${language} but its name spells ${spelled} (${suffixOf(spelled)})`;
  return `${name} is ${language}, so its name ends in ${suffixOf(language)}`;
}

function categoryViolation(
  name: string,
  tier: string,
  pkg: NamedPackage
): string | undefined {
  if (tier === 'apps' || pkg.language === NEUTRAL) return undefined;
  if (!isCategory(pkg.category)) return undefined;
  if (layerOf(categoryOfName(name)) === layerOf(pkg.category)) return undefined;
  return `${name} is ${pkg.category}, so its name ends in ${runtimeSuffix(pkg.category)} before any language suffix`;
}

export function flatPackageViolations(pkg: NamedPackage): readonly string[] {
  const [tier = '', dir = ''] = pkg.dir.split('/');
  const name = typeof pkg.name === 'string' ? pkg.name : '';
  const match = NAME.exec(name);
  if (match === null)
    return [
      `${pkg.dir}: name ${JSON.stringify(pkg.name ?? null)} is not @${tier}/<lower-kebab-case>`,
    ];
  const out: string[] = [];
  if (match[1] !== tier || match[2] !== dir)
    out.push(
      `${pkg.dir}: ${name} lives in ${tier}/${dir}, so it is named @${tier}/${dir}`
    );
  const category = categoryViolation(name, tier, pkg);
  if (category !== undefined) out.push(category);
  const language = languageViolation(name, pkg.language);
  if (language !== null) out.push(language);
  return out;
}
