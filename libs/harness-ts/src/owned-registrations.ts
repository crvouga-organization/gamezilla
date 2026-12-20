// @io-wall-ok filesystem
type Family = 'journey' | 'parameter';
type Registration = {
  readonly file: string;
  readonly load: () => Promise<unknown>;
};

const names = {
  journey: /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-journey\.steps\.ts$/,
  parameter: /^parameter-types(?:-[a-z0-9]+)*\.ts$/,
};

const candidates = {
  journey: /-journey\.steps\.ts$/i,
  parameter: /^\.?parameter-types.*\.ts$/i,
};

function ordered(family: Family, files: Iterable<string>): string[] {
  const result = [...files].sort();
  if (result.length === 0)
    throw new Error('No ' + family + ' registrations found');
  if (new Set(result).size !== result.length)
    throw new Error('Duplicate ' + family + ' registration');
  for (const file of result) {
    if (!names[family].test(file))
      throw new Error('Unexpected ' + family + ' registration: ' + file);
  }
  return result;
}

export async function ownedRegistrations(
  family: Family,
  directory: string,
  scanned: Iterable<string>
): Promise<readonly string[]> {
  const { lstatSync, readdirSync, realpathSync } = await import('node:fs');
  if (
    realpathSync(directory) !== directory ||
    !lstatSync(directory).isDirectory()
  )
    throw new Error('Registration directory must be local: ' + directory);
  const files = ordered(family, scanned);
  const siblings = readdirSync(directory)
    .filter((file) => candidates[family].test(file))
    .sort();
  if (
    siblings.length !== files.length ||
    files.some((file, i) => file !== siblings[i])
  )
    throw new Error('Incomplete ' + family + ' registration scan');
  for (const file of files) {
    const stat = lstatSync(directory + '/' + file);
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size)
      throw new Error('Expected nonempty owned registration file: ' + file);
  }
  return files;
}

export function bundledRegistrations(
  family: Family,
  found: Readonly<Record<string, () => Promise<unknown>>>
): readonly Registration[] {
  const files = Object.keys(found).map((key) => {
    if (!key.startsWith('./'))
      throw new Error('Expected a sibling registration: ' + key);
    return key.slice(2);
  });
  return ordered(family, files).map((file) => {
    const load = found['./' + file];
    if (typeof load !== 'function')
      throw new Error('Missing loader for ' + file);
    return { file, load };
  });
}
