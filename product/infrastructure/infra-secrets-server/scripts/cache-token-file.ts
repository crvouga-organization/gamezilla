// @io-wall-ok process environment filesystem
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { SetupError } from '@platform/os-server/tool-form';
export function storeCacheToken(token: string) {
  const file = join(
    process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config'),
    'turborepo',
    'config.json'
  );
  const config: unknown = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : {};
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw new SetupError('Check the local Turborepo config.');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  if (existsSync(file)) chmodSync(file, 0o600);
  writeFileSync(file, JSON.stringify({ ...config, token }, null, 2) + '\n', {
    mode: 0o600,
  });
}
