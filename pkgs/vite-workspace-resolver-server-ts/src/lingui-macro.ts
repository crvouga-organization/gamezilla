// @io-wall-ok filesystem process
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transformSync } from '@babel/core';
import linguiMacroPlugin, {
  type LinguiPluginOpts,
} from '@lingui/babel-plugin-lingui-macro';
import type { LinguiConfigNormalized } from '@lingui/conf';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import type { Plugin } from 'vite';
import { allowStackTracesOnAnyObject } from './stack-trace-any-object.ts';

export type LinguiMacroOptions = LinguiPluginOpts & {
  readonly linguiConfig: LinguiConfigNormalized;
  readonly cacheDir?: string | undefined;
};

const JSX_MODULE = /\.[cm]?[jt]sx(?:\?|$)/;

export function linguiMacroPackages(
  config: LinguiConfigNormalized
): readonly string[] {
  return [...config.macro.corePackage, ...config.macro.jsxPackage];
}

function computeCacheSalt(
  options: LinguiPluginOpts & { readonly linguiConfig: LinguiConfigNormalized }
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        descriptorFields: options.descriptorFields,
        macro: options.linguiConfig.macro,
        runtimeConfigModule: options.linguiConfig.runtimeConfigModule,
        sourceLocale: options.linguiConfig.sourceLocale,
      })
    )
    .digest('hex');
}

function cacheFilePath(
  cacheDir: string | undefined,
  cacheSalt: string,
  filename: string,
  code: string
): string | undefined {
  if (cacheDir === undefined) return undefined;
  const digest = createHash('sha256')
    .update(cacheSalt)
    .update('\0')
    .update(filename)
    .update('\0')
    .update(code)
    .digest('hex');
  return join(cacheDir, `${digest}.js`);
}

function readCachedTransform(cacheFile: string): string | null {
  try {
    return readFileSync(cacheFile, 'utf8');
  } catch {
    return null;
  }
}

function writeCachedTransform(cacheFile: string, code: string): void {
  const temp = `${cacheFile}.${String(process.pid)}.tmp`;
  try {
    writeFileSync(temp, code);
    renameReplacing(temp, cacheFile);
  } catch {
    rmSync(temp, { force: true });
  }
}

function transformWithBabel(
  code: string,
  filename: string,
  sourceMaps: boolean,
  pluginOptions: LinguiPluginOpts & {
    readonly linguiConfig: LinguiConfigNormalized;
  }
) {
  return transformSync(code, {
    filename,
    babelrc: false,
    configFile: false,
    sourceMaps,
    parserOpts: {
      plugins: [
        'jsx',
        'decorators',
        ...(/\.[cm]?tsx$/.test(filename) ? (['typescript'] as const) : []),
      ],
    },
    plugins: [[linguiMacroPlugin, pluginOptions]],
  });
}

function runCachedTransform(args: {
  readonly code: string;
  readonly filename: string;
  readonly sourceMaps: boolean;
  readonly cacheDir: string | undefined;
  readonly cacheSalt: string;
  readonly pluginOptions: LinguiPluginOpts & {
    readonly linguiConfig: LinguiConfigNormalized;
  };
}) {
  const cacheFile = args.sourceMaps
    ? undefined
    : cacheFilePath(args.cacheDir, args.cacheSalt, args.filename, args.code);
  if (cacheFile !== undefined) {
    const cached = readCachedTransform(cacheFile);
    if (cached !== null) return { code: cached, map: null };
  }
  const result = transformWithBabel(
    args.code,
    args.filename,
    args.sourceMaps,
    args.pluginOptions
  );
  if (result?.code == null) return null;
  if (cacheFile !== undefined) writeCachedTransform(cacheFile, result.code);
  return { code: result.code, map: result.map ?? null };
}

export function linguiMacro(options: LinguiMacroOptions): Plugin {
  const { cacheDir, ...pluginOptions } = options;
  const packages = linguiMacroPackages(pluginOptions.linguiConfig);
  const cacheSalt =
    cacheDir === undefined ? '' : computeCacheSalt(pluginOptions);
  let sourceMaps = true;
  allowStackTracesOnAnyObject();
  return {
    name: 'lingui-macro',
    enforce: 'pre',
    configResolved(config) {
      sourceMaps =
        config.command !== 'build' || Boolean(config.build.sourcemap);
    },
    transform: {
      filter: {
        id: JSX_MODULE,
        code: { include: [...packages] },
      },
      async handler(code, id) {
        if (!packages.some((name) => code.includes(name))) return null;
        const filename = id.split('?', 1)[0] ?? id;
        return runCachedTransform({
          code,
          filename,
          sourceMaps,
          cacheDir,
          cacheSalt,
          pluginOptions,
        });
      },
    },
  };
}
