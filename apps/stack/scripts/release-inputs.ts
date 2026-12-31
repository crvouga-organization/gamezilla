// @io-wall-ok process environment platform
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  componentInput,
  type ReleaseComponent,
} from '@product/infra-server/release-inputs';

export function inputKey(
  part: ReleaseComponent,
  entries: readonly string[],
  env: NodeJS.ProcessEnv
) {
  const source = entries.filter((entry) =>
    componentInput(part, entry.slice(entry.indexOf('\t') + 1))
  );
  const config = Object.keys(env)
    .filter(
      (name) =>
        name === 'PRODUCT_IDENTITY_JSON' ||
        name === 'SECRETS_ENV' ||
        (part === 'web' &&
          ((/^VITE_/.test(name) && name !== 'VITE_COMMIT_HASH') ||
            [
              'APPLE_APP_ID_PREFIX',
              'PLAY_APP_SIGNING_CERTIFICATES',
              'WEB_CLIENT_GOOGLE_CLIENT_ID',
              'STRIPE_PUBLISHABLE_KEY',
              'PADDLE_CHECKOUT_URL',
              'API_URL',
            ].includes(name)))
    )
    .sort()
    .map((name) => [name, env[name]]);
  return createHash('sha256')
    .update(
      JSON.stringify([
        1,
        part,
        Bun.version,
        process.platform,
        process.arch,
        config,
        source,
      ])
    )
    .digest('hex');
}

export function releaseInputs(root: string) {
  const entries = execFileSync('git', ['ls-files', '--stage', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
  if (!entries.length) throw new Error('Missing release inputs');
  return {
    web: inputKey('web', entries, process.env),
    api: inputKey('api', entries, process.env),
  };
}
