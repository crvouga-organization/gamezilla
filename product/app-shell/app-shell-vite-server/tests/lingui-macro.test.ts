import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import {
  linguiMacro,
  linguiMacroPackages,
} from '@product/app-shell-vite-server/lingui-macro';
import type { Plugin } from 'vite';

const linguiConfig = getConfig({
  configPath: resolve(import.meta.dirname, '../../../../apps/lingui.config.ts'),
});

type Handler = (
  code: string,
  id: string
) =>
  | Promise<{ code: string; map?: unknown } | null>
  | { code: string; map?: unknown }
  | null;

type TransformHook = {
  readonly filter: {
    readonly id: RegExp;
    readonly code: { readonly include: readonly string[] };
  };
  readonly handler: Handler;
};

function isTransformHook(hook: unknown): hook is TransformHook {
  return (
    typeof hook === 'object' &&
    hook !== null &&
    'filter' in hook &&
    'handler' in hook &&
    typeof hook.handler === 'function'
  );
}

function transformHook(plugin: Plugin): TransformHook {
  const hook: unknown = plugin.transform;
  if (!isTransformHook(hook))
    throw new Error('linguiMacro exposes no object transform hook');
  return hook;
}

function transform(code: string, id: string) {
  return transformHook(linguiMacro()).handler(code, id);
}

test('compiles a macro in a TSX module and keeps its JSX for Solid', async () => {
  const result = await transform(
    [
      "import { t } from '@lingui/core/macro';",
      'export const Hello = (props: { name: string }) => <p>{t`Hello ${props.name}`}</p>;',
    ].join('\n'),
    '/repo/product/play/x/src/hello.tsx'
  );
  expect(result?.code).not.toContain('@lingui/core/macro');
  expect(result?.code).toContain('i18n._');
  expect(result?.code).toContain('message: "Hello {0}"');
  expect(result?.code).toContain('<p>');
});

test('leaves a module that imports no macro untouched', async () => {
  const result = await transform(
    'export const Plain = () => <p>plain</p>;',
    '/repo/product/play/x/src/plain.tsx'
  );
  expect(result).toBeNull();
});

test('resolves catalog files from the repository when the config lives under apps', () => {
  const root = resolve(import.meta.dirname, '../../../..').replaceAll(
    '\\',
    '/'
  );
  expect(linguiConfig.rootDir).toBe(root);
  expect(linguiConfig.catalogs[0]?.path).toBe(
    `${root}/product/app-shell/app-root-shared/locales/{locale}/messages`
  );
});

test('recognises every macro package the Lingui config names', () => {
  expect(linguiMacroPackages(linguiConfig)).toEqual([
    '@lingui/core/macro',
    '@platform/lingui-solid-client/macro',
  ]);
});

test('compiles aliased Solid macros, Trans and useLingui, and keeps message text', async () => {
  const result = await transform(
    [
      'import {',
      '  Trans as T,',
      '  useLingui as useL,',
      '} from "@platform/lingui-solid-client/macro";',
      'export const Card = () => {',
      '  const { t: tr } = useL();',
      '  return <T>Hello <b>{tr`world`}</b></T>;',
      '};',
    ].join('\n'),
    '/repo/product/play/x/src/card.tsx?v=1'
  );
  expect(result?.code).not.toContain('lingui-solid-client/macro');
  expect(result?.code).toContain('@platform/lingui-solid-client/runtime');
  expect(result?.code).toContain('message: "Hello <0>{0}</0>"');
  expect(result?.code).toContain('message: "world"');
});

test('compiles a macro in a JSX module', async () => {
  const result = await transform(
    [
      "import { t as translate } from '@lingui/core/macro';",
      'export const label = () => <i>{translate`Label`}</i>;',
    ].join('\n'),
    '/repo/product/play/x/src/label.jsx'
  );
  expect(result?.code).not.toContain('@lingui/core/macro');
  expect(result?.code).toContain('message: "Label"');
});

test('hands Vite a filter that selects exactly the JSX modules naming a macro package', () => {
  const hook = transformHook(
    linguiMacro({ descriptorFields: 'all', linguiConfig })
  );
  for (const id of ['/a.tsx', '/a.jsx', '/a.mtsx', '/a.tsx?import']) {
    expect(hook.filter.id.test(id)).toBe(true);
  }
  for (const id of ['/a.ts', '/a.css', '/a.tsx.map']) {
    expect(hook.filter.id.test(id)).toBe(false);
  }
  expect(hook.filter.code.include).toEqual(linguiMacroPackages(linguiConfig));
});

// regression: babel-stack-rewriter-breaks-vite-import
test('after a transform, objects that only inherit from Error still capture stacks', async () => {
  await transform(
    "import { t } from '@lingui/core/macro';\nexport const a = t`A`;",
    '/repo/product/play/x/src/a.tsx'
  );
  const inheritsFromError: object = Object.create(new Error('prototype error'));
  expect(() => Error.captureStackTrace(inheritsFromError)).not.toThrow();
  expect(await import('vite')).toHaveProperty('createServer');
});

test('omits sourcemaps in production builds when Vite sourcemaps are disabled', async () => {
  const plugin = linguiMacro();
  const resolveHook: unknown = plugin.configResolved;
  if (typeof resolveHook !== 'function')
    throw new Error('linguiMacro exposes no configResolved hook');
  const sample =
    "import { t } from '@lingui/core/macro';\nexport const a = t`A`;";
  Reflect.apply(resolveHook, undefined, [
    { command: 'build', build: { sourcemap: false } },
  ]);
  const prod = await transformHook(plugin).handler(
    sample,
    '/repo/product/play/x/src/a.tsx'
  );
  expect(prod?.code).toContain('message: "A"');
  expect(prod?.map).toBeNull();

  Reflect.apply(resolveHook, undefined, [
    { command: 'serve', build: { sourcemap: false } },
  ]);
  const dev = await transformHook(plugin).handler(
    sample,
    '/repo/product/play/x/src/a.tsx'
  );
  expect(dev?.map).not.toBeNull();
});
