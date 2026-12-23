export const OBS_QUERY_KEYS = [
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_BUCKET',
  'S3_ENDPOINT',
  'S3_REGION',
  'OBS_READONLY_DATABASE_URL',
] as const;

export const PLATFORM_QUERY_KEYS = [
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
] as const;

export function productionQueryRequested(argv: readonly string[]): boolean {
  const source = flagValue(argv, 'source');
  return (
    argv[0] === 'platform' ||
    argv[0] === 'production-diagnostics' ||
    source === 'prod'
  );
}

export function queryKeysUnset(
  env: Readonly<Record<string, string | undefined>>,
  keys: readonly string[]
): readonly string[] {
  return keys.filter((key) => (env[key]?.trim() ?? '') === '');
}

export function takeEnvFlag(argv: readonly string[]): {
  readonly env: string | undefined;
  readonly argv: readonly string[];
} {
  const rest: string[] = [];
  let env: string | undefined;
  let consumedNext = false;
  for (const [i, arg] of argv.entries()) {
    if (consumedNext) {
      consumedNext = false;
      continue;
    }
    if (arg.startsWith('--env=')) env = arg.slice('--env='.length);
    else if (arg === '--env') {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        env = next;
        consumedNext = true;
      }
    } else rest.push(arg);
  }
  return { env: env === '' ? undefined : env, argv: rest };
}

export function fillUnsetEnv(
  env: Record<string, string | undefined>,
  values: ReadonlyMap<string, string>,
  keys: readonly string[]
): void {
  for (const key of keys) {
    const current = env[key];
    if (current !== undefined && current !== '') continue;
    const value = values.get(key);
    if (value === undefined || value === '') continue;
    env[key] = value;
  }
}

function flagValue(argv: readonly string[], name: string): string | undefined {
  const flag = `--${name}`;
  const inline = argv.find((arg) => arg.startsWith(`${flag}=`));
  if (inline !== undefined) return inline.slice(flag.length + 1);
  const index = argv.indexOf(flag);
  const next = index === -1 ? undefined : argv[index + 1];
  if (next === undefined || next.startsWith('--')) return undefined;
  return next;
}
