// @io-wall-ok filesystem network timers
import { existsSync } from 'node:fs';
import { wallClock } from '@platform/clock-shared/wall';
import * as z from 'zod';

const platforms = ['tiktok', 'youtube', 'instagram'];
const api = 'https://api.upload-post.com/api';
const profileSchema = z.object({
  username: z.string(),
  social_accounts: z.record(z.string(), z.unknown()),
});
const accountSchema = z.object({ reauth_required: z.boolean().optional() });
const configSchema = z.object({
  profile: z.string().min(1),
  key: z.string().min(1),
});
type Config = z.infer<typeof configSchema>;
type Post = { title: string; file: string };

async function checkAccounts({ profile, key }: Config) {
  const response = await fetch(api + '/uploadposts/users', {
    headers: { Authorization: 'Apikey ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw Error('Upload-Post profile lookup failed ' + response.status);
  const { profiles } = z
    .object({ profiles: z.array(profileSchema) })
    .parse(await response.json());
  const accounts = profiles.find(
    (p) => p.username === profile
  )?.social_accounts;
  for (const platform of platforms) {
    const account = accountSchema.safeParse(accounts?.[platform]);
    if (!account.success || account.data.reauth_required)
      throw Error(
        'Connect ' + platform + ' on the selected Upload-Post profile'
      );
  }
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
  const result = z
    .object({ success: z.boolean().optional(), job_id: z.string() })
    .parse(await response.json());
  if (!result.job_id || result.success === false)
    throw Error('No scheduling confirmation for ' + post.file);
  await Bun.write(
    post.file + '.scheduled.json',
    JSON.stringify({ job: result.job_id, at, platforms, title: post.title })
  );
}

export async function publish(posts: Post[], date: string, configFile: string) {
  const pending = posts.filter((p) => !existsSync(p.file + '.scheduled.json'));
  if (!pending.length) return;
  const config = configSchema.parse(await Bun.file(configFile).json());
  await checkAccounts(config);
  const first = Math.max(
    wallClock.now() + 600000,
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
