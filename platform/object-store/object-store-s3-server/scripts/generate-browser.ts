// @io-wall-ok filesystem
import { resolve } from 'node:path';
import { dependencies } from '../package.json' with { type: 'json' };

const result = await Bun.build({
  entrypoints: [resolve(import.meta.dirname, '../src/impl-s3.ts')],
  outdir: resolve(import.meta.dirname, '../.cache/browser'),
  target: 'browser',
  format: 'esm',
  external: Object.entries(dependencies).flatMap(([name, version]) =>
    version.startsWith('workspace:') ? [name, name + '/*'] : []
  ),
  minify: true,
});

if (!result.success)
  throw new AggregateError(result.logs, 'S3 browser build failed');
