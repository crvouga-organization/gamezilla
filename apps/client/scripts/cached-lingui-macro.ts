// @io-wall-ok filesystem process
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const CACHE_VERSION = 'v2';

type CachedTransform = { readonly code: string; readonly map: string | null };

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function cacheFilePath(cacheDir: string, filename: string): string {
  return join(cacheDir, `${sha256(filename)}.json`);
}

function contentDigest(filename: string, code: string): string {
  return sha256(`${CACHE_VERSION}\0${filename}\0${code}`);
}

function readCached(
  cacheFile: string,
  expectedHash: string
): CachedTransform | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'hash' in parsed &&
      'code' in parsed &&
      parsed.hash === expectedHash &&
      typeof parsed.code === 'string' &&
      'map' in parsed &&
      (parsed.map === null || typeof parsed.map === 'string')
    ) {
      return { code: parsed.code, map: parsed.map };
    }
    return null;
  } catch {
    return null;
  }
}

function writeCached(
  cacheDir: string,
  cacheFile: string,
  hash: string,
  { code, map }: CachedTransform
): void {
  const temp = `${cacheFile}.${String(process.pid)}.${hash.slice(0, 12)}.tmp`;
  try {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(temp, JSON.stringify({ hash, code, map }));
    rmSync(cacheFile, { force: true });
    linkSync(temp, cacheFile);
  } catch {
    rmSync(temp, { force: true });
    return;
  }
  rmSync(temp, { force: true });
}

function transformed(
  value: unknown,
  sourceMaps: boolean
): CachedTransform | null {
  if (typeof value !== 'object' || value === null || !('code' in value)) {
    return null;
  }
  if (typeof value.code !== 'string') return null;
  const map = sourceMaps && 'map' in value ? value.map : null;
  return {
    code: value.code,
    map: map ? JSON.stringify(map) : null,
  };
}

export function cachedLinguiMacro(
  plugin: Plugin,
  cacheDir: string | undefined
): Plugin {
  const inner = plugin.transform;
  if (
    cacheDir === undefined ||
    cacheDir.trim().length === 0 ||
    typeof inner !== 'object' ||
    inner === null ||
    !('handler' in inner)
  ) {
    return plugin;
  }
  const dir = cacheDir.trim();
  let cacheEnabled = false;
  let sourceMaps = false;
  return {
    ...plugin,
    configResolved(config) {
      cacheEnabled = config.command === 'build';
      sourceMaps = Boolean(config.build.sourcemap);
      const hook = plugin.configResolved;
      if (typeof hook === 'function') hook.call(this, config);
    },
    transform: {
      ...inner,
      async handler(code, id, options) {
        if (!cacheEnabled) {
          return inner.handler.call(this, code, id, options);
        }
        const filename = id.split('?', 1)[0] ?? id;
        const file = cacheFilePath(dir, filename);
        const hash = contentDigest(filename, `${String(sourceMaps)}\0${code}`);
        const hit = readCached(file, hash);
        if (hit !== null) return hit;
        const result = await inner.handler.call(this, code, id, options);
        const output = transformed(result, sourceMaps);
        if (output !== null) writeCached(dir, file, hash, output);
        return result;
      },
    },
  };
}
