// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { transformSync, types } from '@babel/core';
import {
  compileArtworkPaint,
  compileTokenTables,
} from '@platform/ui-shared/document-build';
import type { Plugin } from 'vite';

const DESIGN_TOKENS_SUFFIX = '/platform/ui/ui-shared/src/design-tokens.json';
const MAX_TOKEN_NODES = 100_000;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasSrgbHex(value: Readonly<Record<string, unknown>>): boolean {
  return (
    value['colorSpace'] === 'srgb' &&
    typeof value['hex'] === 'string' &&
    /^#[0-9a-f]{6}$/.test(value['hex'])
  );
}

function isImpliedColorField(key: string, entry: unknown): boolean {
  return (
    key === 'components' ||
    key === 'colorSpace' ||
    (key === 'alpha' && entry === 1)
  );
}

type Frame = {
  readonly source: unknown;
  readonly assign: (value: unknown) => void;
};

function enqueueObjectChildren(
  source: Readonly<Record<string, unknown>>,
  target: Record<string, unknown>,
  stack: Frame[]
): void {
  const srgbHex = hasSrgbHex(source);
  for (const [key, entry] of Object.entries(source)) {
    if (key === '$description' || key === '$type') continue;
    if (srgbHex && isImpliedColorField(key, entry)) continue;
    stack.push({
      source: entry,
      assign: (next) => {
        target[key] = next;
      },
    });
  }
}

export function stripDesignTokenMetadata(root: unknown): unknown {
  let result: unknown = root;
  const stack: Frame[] = [
    {
      source: root,
      assign: (next) => {
        result = next;
      },
    },
  ];
  for (let step = 0; step < MAX_TOKEN_NODES && stack.length > 0; step++) {
    const frame = stack.pop();
    if (frame === undefined) break;
    if (Array.isArray(frame.source)) {
      const target: unknown[] = new Array(frame.source.length);
      frame.assign(target);
      for (let i = 0; i < frame.source.length; i++) {
        const index = i;
        stack.push({
          source: frame.source[index],
          assign: (next) => {
            target[index] = next;
          },
        });
      }
    } else if (isRecord(frame.source)) {
      const target: Record<string, unknown> = {};
      frame.assign(target);
      enqueueObjectChildren(frame.source, target, stack);
    } else {
      frame.assign(frame.source);
    }
  }
  return result;
}

export function compactDesignTokensJson(rawJson: string): string {
  const parsed: unknown = JSON.parse(rawJson);
  return JSON.stringify(stripDesignTokenMetadata(parsed));
}

function isPaintAttribute(parent: types.Node, attribute: types.JSXAttribute) {
  return (
    types.isJSXOpeningElement(parent) &&
    types.isJSXIdentifier(parent.name) &&
    /^[a-z]/.test(parent.name.name) &&
    (attribute.name.name === 'fill' || attribute.name.name === 'stroke')
  );
}

export function inlineArtworkColors(code: string) {
  return (
    transformSync(code, {
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: ['jsx', 'typescript'] },
      plugins: [
        {
          visitor: {
            JSXAttribute(path) {
              if (!isPaintAttribute(path.parent, path.node)) return;
              const value = path.get('value');
              if (!value.isJSXExpressionContainer()) return;
              const expr = value.get('expression');
              if (!expr.isMemberExpression() || expr.node.computed) return;
              const key = expr.node.property;
              if (
                !types.isIdentifier(key) ||
                !expr
                  .get('object')
                  .referencesImport('@platform/ui-shared/artwork', 'ART')
              )
                return;
              const color = compileArtworkPaint(key.name);
              if (color !== undefined)
                value.replaceWith(types.stringLiteral(color));
            },
          },
        },
      ],
    })?.code ?? code
  );
}

export function compactDesignTokens(): Plugin {
  let production = false;
  return {
    configResolved(config) {
      production = config.command === 'build' && !config.build.watch;
    },
    name: 'compact-design-tokens',
    enforce: 'pre',
    transform: {
      filter: { id: /\.tsx$/, code: '@platform/ui-shared/artwork' },
      handler(code) {
        return production ? inlineArtworkColors(code) : null;
      },
    },
    load(id) {
      const normalized = id.replaceAll('\\', '/');
      if (!normalized.endsWith(DESIGN_TOKENS_SUFFIX))
        return production ? compileTokenTables(normalized) : null;
      return compactDesignTokensJson(readFileSync(id, 'utf8'));
    },
  };
}
