// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { artifactDigest } from '@platform/vite-workspace-resolver-server/artifact-protection';
import type { Plugin } from 'vite';

const database = [
  'db-host-shared-worker.js',
  'sql-host.html',
  'sql-host.js',
  'sqlite-worker.js',
  'sqlite3.wasm',
];

const hashedAsAsset = new Set(['sqlite-worker.js', 'sqlite3.wasm']);

export function offlinePlay(publicDir: string): Plugin {
  return {
    name: 'offline-play',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const html = bundle['index.html'];
        if (!html) return;
        const assets = Object.keys(bundle)
          .filter((path) => path.startsWith('assets/'))
          .sort();
        const entry = assets.find(
          (path) =>
            path.startsWith('assets/index-') &&
            path.endsWith('.js') &&
            bundle[path]?.type === 'chunk' &&
            bundle[path].isEntry
        );
        if (!entry || html.type !== 'asset')
          throw new Error('Missing offline entry');
        const hashedWorker = assets.some((path) =>
          path.startsWith('assets/sqlite-worker-')
        );
        const sql = database
          .filter((name) => !(hashedWorker && hashedAsAsset.has(name)))
          .map((name) => '/sql-workers/' + name);
        const worker = readFileSync(
          new URL('./offline-worker.js', import.meta.url),
          'utf8'
        );
        const version = artifactDigest(
          JSON.stringify([
            worker,
            html.source,
            assets,
            ...sql.map((path) =>
              artifactDigest(readFileSync(resolve(publicDir, path.slice(1))))
            ),
          ])
        );
        const manifest = {
          version,
          entry: '/' + entry,
          paths: [...assets.map((path) => '/' + path), ...sql],
        };
        this.emitFile({
          type: 'asset',
          fileName: 'offline-play.js',
          source:
            'const release = ' + JSON.stringify(manifest) + ';\n' + worker,
        });
      },
    },
  };
}
