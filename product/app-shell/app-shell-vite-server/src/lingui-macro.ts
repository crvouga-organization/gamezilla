import { transformSync } from '@babel/core';
import linguiMacroPlugin, {
  type LinguiPluginOpts,
} from '@lingui/babel-plugin-lingui-macro';
import type { LinguiConfigNormalized } from '@lingui/conf';
import type { Plugin } from 'vite';
import { allowStackTracesOnAnyObject } from './stack-trace-any-object.ts';

export type LinguiMacroOptions = LinguiPluginOpts & {
  readonly linguiConfig: LinguiConfigNormalized;
};

const JSX_MODULE = /\.[cm]?[jt]sx(?:\?|$)/;

export function linguiMacroPackages(
  config: LinguiConfigNormalized
): readonly string[] {
  return [...config.macro.corePackage, ...config.macro.jsxPackage];
}

export function linguiMacro(options: LinguiMacroOptions): Plugin {
  const packages = linguiMacroPackages(options.linguiConfig);
  let sourceMaps = true;
  allowStackTracesOnAnyObject();
  return {
    name: 'lingui-macro',
    enforce: 'pre',
    configResolved(config) {
      sourceMaps =
        config.command === 'serve' || Boolean(config.build.sourcemap);
    },
    transform: {
      filter: {
        id: JSX_MODULE,
        code: { include: [...packages] },
      },
      handler(code, id) {
        if (!packages.some((name) => code.includes(name))) return null;
        const filename = id.split('?', 1)[0] ?? id;
        const result = transformSync(code, {
          filename,
          babelrc: false,
          configFile: false,
          sourceMaps,
          parserOpts: {
            plugins: [
              'jsx',
              'decorators',
              ...(/\.[cm]?tsx$/.test(filename)
                ? (['typescript'] as const)
                : []),
            ],
          },
          plugins: [[linguiMacroPlugin, options]],
        });
        if (result?.code == null) return null;
        return {
          code: result.code,
          map: sourceMaps ? (result.map ?? null) : null,
        };
      },
    },
  };
}
