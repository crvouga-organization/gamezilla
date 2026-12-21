// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  compileOpening,
  type OpeningSubject,
} from '@pkgs/ui-root-shared-ts/document-build';
import type { Plugin, PluginOption } from 'vite';
import { inlineDocumentFragments } from './inline-document-fragments.ts';
import { preloadFont } from './preload-font.ts';

export { compileDesignSystem } from '@pkgs/tailwind-shared-ts/compiler';

export type DesignSystemViteSetup = {
  readonly warmup: readonly string[];
  readonly plugins: readonly PluginOption[];
  readonly define: Readonly<Record<string, string>>;
};

function recoveryDocument(path: string, fileName: string): Plugin {
  return {
    name: 'standalone-recovery',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/' + fileName) {
          next();
          return;
        }
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(readFileSync(path));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: readFileSync(path) });
    },
  };
}

export function openingDocument(repoRoot: string, subject: OpeningSubject) {
  const policy = compileOpening(subject);
  const paths = Object.fromEntries(
    Object.entries(policy.fragments).map(([key, path]) => [
      key,
      resolve(repoRoot, path),
    ])
  );
  const fragments = inlineDocumentFragments(paths, policy.inlineStyles);
  const template = (entry: string) => {
    const source = readFileSync(resolve(repoRoot, policy.template), 'utf8');
    return policy.format(source.replace('%ENTRY_SCRIPT%', () => entry.trim()));
  };
  const render = (entry: string) =>
    fragments.transformIndexHtml.handler(template(entry));
  return { template, render, policy };
}

export function designSystemViteSetup(options: {
  readonly repoRoot: string;
  readonly subject: OpeningSubject;
}): DesignSystemViteSetup {
  const { render, policy } = openingDocument(options.repoRoot, options.subject);
  const plugins: PluginOption[] = [
    {
      name: 'semantic-opening',
      config(_, { command }) {
        if (command === 'build' && policy.scopedName)
          return {
            css: { modules: { generateScopedName: policy.scopedName } },
          };
        return {};
      },
      transformIndexHtml: { order: 'pre', handler: render },
    },
  ];
  if (policy.preload) plugins.push(preloadFont(policy.preload));
  const recovery = policy.recovery;
  if (recovery)
    plugins.push(
      recoveryDocument(resolve(options.repoRoot, recovery.path), recovery.file)
    );
  return { plugins, define: policy.define, warmup: policy.warmup };
}
