// @io-wall-ok filesystem process
import { createHash } from 'node:crypto';
import { linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

function cacheFilePath(
  cacheDir: string,
  filename: string,
  code: string
): string {
  const digest = createHash('sha256')
    .update(filename)
    .update('\0')
    .update(code)
    .digest('hex');
  return join(cacheDir, `${digest}.js`);
}

function readCached(cacheFile: string): string | null {
  try {
    return readFileSync(cacheFile, 'utf8');
  } catch {
    return null;
  }
}

function writeCached(cacheFile: string, code: string): void {
  const temp = `${cacheFile}.${String(process.pid)}.tmp`;
  try {
    writeFileSync(temp, code);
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
    typeof inner !== 'object' ||
    inner === null ||
    !('handler' in inner)
  ) {
    return plugin;
  }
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
        const file = cacheFilePath(cacheDir, filename, code);
        const hit = readCached(file);
        if (hit !== null) return { code: hit, map: null };
        const result = await inner.handler.call(this, code, id, options);
        const output = transformedCode(result);
        if (output !== null) writeCached(file, output);
        return result;
      },
    },
  };
}
