// @io-wall-ok filesystem
import { createHmac, timingSafeEqual } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { ReleaseComponent } from '@product/infra-server/release-inputs';

type Component = {
  part: ReleaseComponent;
  input: string;
  commit: string;
  dir: string;
  store: Pick<ObjectStore, 'get' | 'put'> | null;
  secret: string;
  build: () => Promise<void>;
  publish?: () => Promise<void>;
  warn: (reason: string) => void;
};

function identity({ part, input }: Component) {
  return 'components/v1/' + part + '/' + input + '.tar.gz';
}

function authenticate(component: Component, bytes: Uint8Array) {
  return createHmac('sha256', component.secret)
    .update('release-component\0' + identity(component) + '\0')
    .update(bytes)
    .digest();
}

function pack(dir: string) {
  const entries = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) return [];
      if (!stat.isFile() || stat.nlink !== 1)
        throw new Error('Unexpected build file');
      return [[name, Bun.file(path)] as const];
    });
  return new Bun.Archive(Object.fromEntries(entries), {
    compress: 'gzip',
    level: 1,
  }).bytes();
}

async function save(c: Component) {
  if (!c.store || !c.secret) return;
  const bytes = Buffer.concat([Buffer.from(c.commit), await pack(c.dir)]);
  const sealed = Buffer.concat([authenticate(c, bytes), bytes]);
  await c.store.put(identity(c), sealed, 'application/octet-stream', null);
}

async function restore(c: Component) {
  if (!c.store || !c.secret) return;
  const item = await c.store.get(identity(c));
  if (!item) return;
  const bytes = Buffer.from(await new Response(item.body).arrayBuffer());
  const body = bytes.subarray(32);
  if (
    bytes.length <= 72 ||
    !timingSafeEqual(bytes.subarray(0, 32), authenticate(c, body))
  )
    throw new Error('Invalid component');
  const commit = body.subarray(0, 40).toString();
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid source');
  removeTree(c.dir);
  mkdirSync(c.dir, { recursive: true });
  await new Bun.Archive(body.subarray(40)).extract(c.dir);
  const entry = c.part === 'web' ? 'index.html' : 'worker.js';
  if (!lstatSync(join(c.dir, entry)).size)
    throw new Error('Incomplete component');
  return commit;
}

export async function materializeComponent(c: Component) {
  const source = await restore(c).catch(() => {
    c.warn('Building ' + c.part + ' because reuse is unavailable');
    return undefined;
  });
  if (source)
    return {
      input: c.input,
      commit: source,
      reused: true,
      publish: async () => {},
    };
  removeTree(c.dir);
  await c.build();
  async function publish() {
    await c.publish?.();
    await save(c).catch(() =>
      c.warn('Could not persist ' + c.part + ' for reuse')
    );
  }
  return { input: c.input, commit: c.commit, reused: false, publish };
}
