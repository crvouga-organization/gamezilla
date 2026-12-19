// @io-wall-ok filesystem process environment network
import { existsSync } from 'node:fs';
import type { Clip } from './marketing-games';

const platforms = ['tiktok', 'youtube', 'instagram'];
const api = 'https://api.upload-post.com/api';
type Profile = {
  username: string;
  social_accounts: Record<string, { reauth_required?: boolean } | null | ''>;
};
type Config = { profile: string; key: string };
type Post = { title: string; file: string };

async function checkAccounts({ profile, key }: Config) {
  const response = await fetch(api + '/uploadposts/users', {
    headers: { Authorization: 'Apikey ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw Error('Upload-Post profile lookup failed ' + response.status);
  const { profiles } = (await response.json()) as { profiles: Profile[] };
  const accounts = profiles.find(
    (p) => p.username === profile
  )?.social_accounts;
  for (const platform of platforms) {
    const account = accounts?.[platform];
    if (!account || account.reauth_required)
      throw Error(
        'Connect ' + platform + ' on the selected Upload-Post profile'
      );
  }
}

export function postFor(clip: Clip, file: string): Post {
  return {
    file,
    title:
      clip.hook +
      ' ' +
      clip.hint +
      ' #' +
      clip.name.replaceAll(' ', '') +
      ' #Shorts',
  };
}

async function schedule(post: Post, config: Config, at: string) {
  const body = new FormData();
  for (const platform of platforms) body.append('platform[]', platform);
  const fields = {
    user: config.profile,
    title: post.title,
    scheduled_date: at,
    media_type: 'REELS',
    privacyStatus: 'public',
    categoryId: '20',
    privacy_level: 'PUBLIC_TO_EVERYONE',
    brand_organic_toggle: 'true',
    disable_inbox_fallback: 'true',
  };
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  body.set('video', Bun.file(post.file), post.file.split('/').pop());
  const id = [config.profile, ...post.file.split('/').slice(-2)].join('-');
  const response = await fetch(api + '/upload', {
    method: 'POST',
    body,
    redirect: 'error',
    headers: { Authorization: 'Apikey ' + config.key, 'Idempotency-Key': id },
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok)
    throw Error(
      'Scheduling ' + post.file + ' failed with HTTP ' + response.status
    );
  const result = (await response.json()) as {
    success?: boolean;
    job_id?: string;
  };
  if (!result.job_id || result.success === false)
    throw Error('No scheduling confirmation for ' + post.file);
  await Bun.write(
    post.file + '.scheduled.json',
    JSON.stringify({ job: result.job_id, at, platforms, title: post.title })
  );
  process.stdout.write('Scheduled ' + post.file + ' at ' + at + '\n');
}

export async function publish(posts: Post[], date: string, configFile: string) {
  const pending = posts.filter((p) => !existsSync(p.file + '.scheduled.json'));
  if (!pending.length) return;
  const config = (await Bun.file(configFile).json()) as Config;
  if (!config.key || !config.profile)
    throw Error('Missing Upload-Post key or profile');
  await checkAccounts(config);
  // Phoenix stays on UTC-7. Spread late starts across the remaining day.
  const first = Math.max(
    Date.now() + 600000,
    Date.parse(date + 'T08:00:00-07:00')
  );
  const last = Date.parse(date + 'T21:30:00-07:00');
  const interval = Math.max(
    1800000,
    Math.floor((last - first) / Math.max(1, posts.length - 1))
  );
  for (const [i, post] of posts.entries()) {
    if (!pending.includes(post)) continue;
    const at = first + i * interval;
    if (at >= Date.parse(date + 'T23:59:59-07:00'))
      throw Error('Too late to schedule remaining clips today');
    await schedule(post, config, new Date(at).toISOString());
  }
}
