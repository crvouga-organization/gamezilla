const PRODUCT_SPEC_HOMES = {
  'conformance.yaml': 'developer-tools',
  'journeys.yaml': 'journeys',
  'product.machine.json': 'developer-tools',
  'ubiquitous-language.yml': 'shared-kernel',
} as const;
export type ProductSpecFile = keyof typeof PRODUCT_SPEC_HOMES;

function isProductSpecFile(name: string): name is ProductSpecFile {
  return Object.hasOwn(PRODUCT_SPEC_HOMES, name);
}

export const PRODUCT_SPEC_FILE_NAMES: readonly ProductSpecFile[] =
  Object.keys(PRODUCT_SPEC_HOMES).filter(isProductSpecFile);

export function placedProductSpecFile(name: ProductSpecFile): string {
  return `product/${PRODUCT_SPEC_HOMES[name]}/specs/${name}`;
}

export function contextSpecFolders(context: string): readonly string[] {
  return [
    `specs/${context}`,
    `product/${context}/specs`,
    `product/games/${context}/specs`,
    `platform/${context}/specs`,
  ];
}

const FOLDER =
  '(?:specs/([a-z0-9-]+)|(?:product/(?:games/)?|platform/)([a-z0-9-]+)/specs)';
const FOLDER_PATH = new RegExp(`^${FOLDER}$`);
const REPO_PATH = new RegExp(`^${FOLDER}/(.+)$`);
const EMBEDDED = new RegExp(`(?<=^|/)${FOLDER}(?=/)`, 'g');
const ANY_PATH = new RegExp(`(?:^|/)${FOLDER}/([^/]+)$`);

export function productSpecFileAt(path: string): ProductSpecFile | null {
  return (
    PRODUCT_SPEC_FILE_NAMES.find(
      (name) => path === `specs/${name}` || path === placedProductSpecFile(name)
    ) ?? null
  );
}

export function contextOfSpecFolder(folder: string): string | null {
  const match = FOLDER_PATH.exec(folder);
  return match?.[1] ?? match?.[2] ?? null;
}

type SpecPath = { readonly context: string; readonly file: string };

export function contextSpecAt(path: string): SpecPath | null {
  if (productSpecFileAt(path) !== null) return null;
  const match = REPO_PATH.exec(path);
  const context = match?.[1] ?? match?.[2];
  const file = match?.[3];
  return context === undefined || file === undefined ? null : { context, file };
}

export function isSpecPath(path: string): boolean {
  return (
    path.startsWith('specs/') ||
    contextSpecAt(path) !== null ||
    productSpecFileAt(path) !== null
  );
}

export function specKey(path: string): string {
  const match = ANY_PATH.exec(path.replaceAll('\\', '/'));
  const context = match?.[1] ?? match?.[2];
  return context === undefined
    ? path.replace(/^specs\//, '')
    : `${context}/${match?.[3] ?? ''}`;
}

export function replaceSpecFolders(
  path: string,
  replacement: (context: string) => string
): string {
  return path.replace(
    EMBEDDED,
    (folder: string, current?: string, placed?: string) =>
      replacement(current ?? placed ?? folder)
  );
}

function matchesName(pattern: string, file: string): boolean {
  const [head = '', ...rest] = pattern.split('*');
  if (rest.length === 0) return file === pattern;
  const tail = rest.at(-1) ?? '';
  return (
    rest.length === 1 &&
    file.length >= head.length + tail.length &&
    file.startsWith(head) &&
    file.endsWith(tail)
  );
}

export function claimsSpecFile(
  patterns: readonly string[] | undefined,
  file: string
): boolean {
  if (patterns === undefined) return true;
  const excluded = patterns.filter((pattern) => pattern.startsWith('!'));
  const included = patterns.filter((pattern) => !pattern.startsWith('!'));
  if (excluded.some((pattern) => matchesName(pattern.slice(1), file)))
    return false;
  return (
    included.length === 0 ||
    included.some((pattern) => matchesName(pattern, file))
  );
}
