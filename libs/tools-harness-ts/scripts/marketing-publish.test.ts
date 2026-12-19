// @io-wall-ok filesystem
import { expect, spyOn, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { publish } from './marketing-publish';

test('daily publishing requires all three accounts and resumes without duplicate jobs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-posts-'));
  const config = join(dir, 'config.json');
  const videos = ['chess', 'pong'].map((title) => ({
    title,
    file: join(dir, title + '.mp4'),
  }));
  const calls: string[] = [];
  let connected = false;
  const http: {
    fetch: (url: string, options: RequestInit) => Promise<Response>;
  } = globalThis;
  const request = spyOn(http, 'fetch').mockImplementation(
    async (url, options) => {
      if (String(url).endsWith('/users')) {
        const social_accounts = {
          youtube: {},
          instagram: {},
          tiktok: connected ? {} : '',
        };
        return Response.json({
          profiles: [{ username: 'games', social_accounts }],
        });
      }
      const form = options?.body;
      if (!(form instanceof FormData)) throw Error('Expected multipart video');
      expect(form.getAll('platform[]')).toEqual([
        'tiktok',
        'youtube',
        'instagram',
      ]);
      expect(form.get('media_type')).toBe('REELS');
      expect(form.get('privacyStatus')).toBe('public');
      calls.push(new Headers(options?.headers).get('Idempotency-Key') ?? '');
      if (calls.length === 2) return Response.json({}, { status: 429 });
      return Response.json({ job_id: 'job-' + calls.length }, { status: 202 });
    }
  );
  try {
    await Bun.write(config, JSON.stringify({ key: 'mock', profile: 'games' }));
    for (const video of videos) await Bun.write(video.file, 'mock video');
    const run = () => publish(videos, '2099-01-01', config);
    await expect(run()).rejects.toThrow('Connect tiktok');
    expect(calls).toHaveLength(0);
    connected = true;
    await expect(run()).rejects.toThrow('429');
    await run();
    await run();
    expect(calls).toHaveLength(3);
    expect(calls[0]).not.toEqual(calls[1]);
    expect(calls[1]).toEqual(calls[2]);
  } finally {
    request.mockRestore();
    removeTree(dir, { whenLocked: 'leave' });
  }
});
