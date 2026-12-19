// @io-wall-ok filesystem process
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rewardSellers } from '@libs/app-root-shared-ts/reward-sellers';

export function playerRelease(
  env: Readonly<Record<string, string | undefined>>
) {
  const api = new URL(env['API_URL'] ?? '');
  if (api.protocol !== 'https:' || !api.hostname.startsWith('api.'))
    throw new Error('Expected the production API host.');
  const hostname = api.hostname.replace(/^api\./, 'rewards.');
  const origin = 'https://' + hostname;
  const address = env['REWARD_PLAYER_URL'];
  if (address !== origin && address !== origin + '/')
    throw new Error(
      'Use the rewards subdomain of the production site, with no path.'
    );
  const sellers = rewardSellers(env['APPLIXIR_ADS_TXT']);
  if (!sellers.length)
    throw new Error(
      'Provide approved seller records including the AppLixir DIRECT entry.'
    );
  if (
    !env['APPLIXIR_API_KEY']?.trim() ||
    !env['APPLIXIR_GAME_ID']?.trim() ||
    (env['APPLIXIR_CALLBACK_SECRET']?.trim().length ?? 0) < 32
  )
    throw new Error(
      'Incomplete AppLixir configuration. Check the player key, game ID and private callback secret.'
    );
  const config = {
    name: hostname.replaceAll('.', '-'),
    compatibility_date: '2026-09-21',
    workers_dev: false,
    preview_urls: false,
    routes: [{ pattern: hostname, custom_domain: true }],
    assets: { directory: './public', not_found_handling: 'none' },
  };
  return { config, sellers: sellers.join('\n') + '\n' };
}

if (import.meta.main) {
  const { config, sellers } = playerRelease(process.env);
  const dir = join(import.meta.dirname, '../.cache/reward-player');
  const assets = join(dir, 'public');
  mkdirSync(assets, { recursive: true });
  copyFileSync(
    join(import.meta.dirname, '../reward-player/index.html'),
    join(assets, 'index.html')
  );
  for (const name of ['ads.txt', 'app-ads.txt'])
    writeFileSync(join(assets, name), sellers);
  writeFileSync(
    join(assets, '_headers'),
    '/*\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Cache-Control: no-store\n'
  );
  writeFileSync(join(dir, 'wrangler.json'), JSON.stringify(config));
}
