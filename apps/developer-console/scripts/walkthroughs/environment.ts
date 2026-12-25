// @io-wall-ok process timers environment
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import * as z from 'zod';
export const root = resolve(import.meta.dir, '../../../..');
export const storage = resolve(root, '.cache/walkthroughs');
export const browserPath = resolve(root, '.cache/walkthrough-browser');
const local = z
  .string()
  .url()
  .refine((u) => {
    const h = new URL(u);
    return (
      h.protocol === 'http:' && h.hostname === '127.0.0.1' && h.origin === u
    );
  });
const endpoints = z.object({
  web: local,
  api: local,
  billing: local,
  idp: z.object({ google: local, apple: local }),
});
export type Stack = z.infer<typeof endpoints>;
export async function isolated<T>(
  act: (s: Stack) => Promise<T>,
  team = false,
  env?: Readonly<Record<string, string>>
) {
  const child = spawn(
    'bun',
    [
      'apps/product-ts/scripts/isolated-browser-stack.ts',
      ...(team ? ['--local-team'] : []),
    ],
    {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      ...(env ? { env: { ...process.env, ...env } } : {}),
    }
  );
  const ready = Promise.withResolvers<Stack>();
  const done = new Promise<void>((resolve) =>
    child.on('close', () => resolve())
  );
  let last = '';
  child.stderr?.on('data', (buf) => {
    last = (last + String(buf)).slice(-800);
  });
  child.on('error', ready.reject);
  child.on('exit', (code) =>
    ready.reject(new Error('Stack exited ' + code + ' ' + last))
  );
  const timer = setTimeout(
    () => ready.reject(Error('Stack readiness timeout')),
    180000
  );
  if (!child.stdout) throw Error('No startup channel');
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (line.startsWith('READY ')) {
      try {
        ready.resolve(endpoints.parse(JSON.parse(line.slice(6))));
      } catch (e) {
        ready.reject(e);
      }
    }
  });
  try {
    return await act(await ready.promise);
  } finally {
    clearTimeout(timer);
    if (child.connected) child.disconnect();
    await done;
  }
}
