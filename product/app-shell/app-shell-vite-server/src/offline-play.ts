// @io-wall-ok filesystem
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { artifactDigest } from '@product/app-shell-vite-server/artifact-protection';
import type { Plugin } from 'vite';

const database = [
  'db-host-shared-worker.js',
  'sql-host.html',
  'sql-host.js',
  'sqlite-worker.js',
  'sqlite3.wasm',
];

const hashedAsAsset = new Set(['sqlite-worker.js', 'sqlite3.wasm']);

function databasePaths(publicDir: string, hashedWorker: boolean) {
  const programs = readdirSync(resolve(publicDir, 'sql-workers/programs'))
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => 'programs/' + name);
  return [...database, ...programs]
    .filter((name) => !(hashedWorker && hashedAsAsset.has(name)))
    .map((name) => '/sql-workers/' + name);
}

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
        const sql = databasePaths(publicDir, hashedWorker);
        const worker = readFileSync(
          new URL('./offline-worker.js', import.meta.url),
          'utf8'
        );
        const version = artifactDigest(
          JSON.stringify([
            worker,
            html.source,
            assets,
            sql,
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

export function openingFiles() {
  const packed = readFileSync(
    new URL('../assets/jan13-v1.jsonl.gz', import.meta.url)
  );
  const files = gunzipSync(packed).toString('utf8').trimEnd().split('\n');
  if (files.length !== 256) throw new Error('Incomplete opening snapshot');
  const version = artifactDigest(packed).slice(0, 12);
  return files.map((data, id) => ({
    name: `chess-book-${id}-${version}.json`,
    data,
  }));
}

export function openingAssets(): Plugin {
  return {
    name: 'opening-assets',
    configResolved({ publicDir }) {
      if (!publicDir) return;
      const dir = join(publicDir, 'assets');
      mkdirSync(dir, { recursive: true });
      for (const file of openingFiles())
        writeFileSync(join(dir, file.name), file.data);
    },
  };
}
