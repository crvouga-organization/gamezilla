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

const CACHE_VERSION = 'v1';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function cacheFilePath(cacheDir: string, filename: string): string {
  return join(cacheDir, `${sha256(filename)}.json`);
}

function contentDigest(filename: string, code: string): string {
  return sha256(`${CACHE_VERSION}\0${filename}\0${code}`);
}

function readCached(cacheFile: string, expectedHash: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'hash' in parsed &&
      'code' in parsed &&
      parsed.hash === expectedHash &&
      typeof parsed.code === 'string'
    ) {
      return parsed.code;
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
  code: string
): void {
  const temp = `${cacheFile}.${String(process.pid)}.${hash.slice(0, 12)}.tmp`;
  try {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(temp, JSON.stringify({ hash, code }));
    rmSync(cacheFile, { force: true });
    linkSync(temp, cacheFile);
  } catch {
    rmSync(temp, { force: true });
    return;
  }
  rmSync(temp, { force: true });
}

function transformedCode(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || !('code' in value)) {
    return null;
  }
  return typeof value.code === 'string' ? value.code : null;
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
  return {
    ...plugin,
    configResolved(config) {
      cacheEnabled = config.command === 'build' && !config.build.sourcemap;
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
        const hash = contentDigest(filename, code);
        const hit = readCached(file, hash);
        if (hit !== null) return { code: hit, map: null };
        const result = await inner.handler.call(this, code, id, options);
        const output = transformedCode(result);
        if (output !== null) writeCached(dir, file, hash, output);
        return result;
      },
    },
  };
}
