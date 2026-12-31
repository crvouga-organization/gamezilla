import { describe, expect, test } from 'bun:test';
import { contractViolations } from './semantic-boundary';

const action =
  "import {Action as Save} from '@platform/ui-semantic-client/semantic-action';";
function errors(text: string, path = 'src/widget.tsx') {
  return contractViolations('product/auth/auth-client', [{ text, path }]);
}

test('screens use pet data directly and render through the semantic components', () => {
  expect(
    errors(
      "import { DinosaurPortrait } from '@platform/ui-semantic-client/semantic-portrait'; const avatar = <DinosaurPortrait purpose='account' look={look} />"
    )
  ).toEqual([]);
  expect(
    errors(
      "import { dinosaurPreset, sameDinosaurLook } from '@platform/dinosaur-pet-client/catalog'; sameDinosaurLook(dinosaurPreset('soft'), dinosaurPreset('bold'))"
    )
  ).toEqual([]);
  expect(
    errors("import { DinosaurPet } from '@platform/dinosaur-pet-client/solid'")
  ).toHaveLength(1);
  expect(
    errors(
      "import { mountDinosaur } from '@platform/dinosaur-pet-client/renderer'"
    )
  ).toHaveLength(1);
});

test.each(['keyHint', 'shortcuts', 'shortcutDescription', 'shortcutRepeat'])(
  'custom keyboard binding %s cannot be forwarded',
  (key) => {
    expect(
      errors(action + 'const control=<Save ' + key + '={value}/>').length
    ).toBeGreaterThan(0);
    expect(
      errors('const control=<Wrapped ' + key + '={value}/>').length
    ).toBeGreaterThan(0);
  }
);

test('a harness may open the database of a phone, which renders nothing', () => {
  const api = '@platform/device-capacitor-client/wall-capacitor-sqlite';
  const call = 'createNativeSqliteClient';
  expect(errors(`import { ${call} } from '${api}'; ${call}()`)).toEqual([]);
});

describe('example inputs and the runtime boundary', () => {
  const fixture = '@platform/ui-semantic-client/testing/examples';
  const imported = `import { ExampleContext } from '${fixture}'`;
  test.each(['src/start.tsx', 'src/module.ts', 'src/workers/start.js'])(
    'production module %s cannot depend on stories or test subjects',
    (path) => {
      for (const statement of [
        imported,
        "import './widget.example'",
        "export * from './widget.stories.tsx'",
        "import('../tests/helpers')",
      ]) {
        expect(errors(statement, path).length).toBeGreaterThan(0);
      }
    }
  );
  test.each([
    'src/example.stories.tsx',
    'src/item.example.tsx',
    'storybook/preview.tsx',
  ])('examples in %s can only use semantic components', (path) => {
    expect(errors(imported, path)).toEqual([]);
    for (const body of [
      'const v=<div/>',
      "import { Button } from '@platform/ui-client/button'",
      "import { CSS } from '@platform/ui-semantic-client/testing'",
      `export * from '${fixture}'`,
      `import('${fixture}')`,
      `import * as x from '${fixture}'`,
      'const v=<Wrapper {...args}/>',
      'const v=<Box style={css}/>',
      'const v=<Box as="div"/>',
      'const v=<Box animation="spin"/>',
      'const v=<Box shortcuts={key}/>',
    ])
      expect(errors(body, path).length).toBeGreaterThan(0);
  });
});

test.each([
  "import tailwind from '@tailwindcss/vite'",
  "export * from '@platform/tailwind-shared/compiler'",
  "import '@platform/ui-client/src/hosts.css'",
  "import '@platform/ui-shared/design-tokens'",
])('build configuration cannot select visual primitives via %s', (text) => {
  expect(errors(text, 'vite.config.mts').length).toBeGreaterThan(0);
});

describe('browser controls and renderer factories', () => {
  test.each([
    "import { dynamic as choose } from '@solidjs/web'; const View=choose(()=>tag)",
    "import * as html from '@solidjs/web'",
    "export { Portal } from '@solidjs/web'",
    "const engine=await import('@solidjs/web')",
    "import{render} from 'solid-js/web'",
    "import {h} from 'solid-js/h'",
    "import {jsx as mount} from 'react/jsx-runtime'",
    "import {html} from 'lit'",
    "import {styled} from '@linaria/react'",
    'document.createElement(tag)',
    'const {["create"+"Element"]: mount} = document',
    'const renderer = document[factory]',
    'const viewport = window[query]',
    "const styles = el['style']",
    "node.style.removeProperty('margin')",
    "Reflect['get'](window, 'matchMedia')",
    "Reflect.get(node, 'focus')",
    "node.setAttribute('cl'+'ass', name)",
    "node.setAttributeNS(null, 'style', rules)",
    "node.toggleAttribute('hidden')",
    'node.showPopover()',
    "document.body.insertAdjacentElement('afterbegin', node)",
    "export * from '../scripts/renderer'",
    "import('./scripts/helper')",
    "const attach = document['create'+'Element']",
    'const { createElement: mount } = document',
    "node['sty'+'le'].background='red'",
    "const alias = el.style; alias.opacity = '1'",
    'Object.assign(node, { className: value })',
    "Object.defineProperty(element,'style', options)",
    "Reflect.set(el,'className','hero')",
    "Reflect.get(document,'createElement')",
    'const {matchMedia: query}=window',
    "const mode=window.matchMedia('(width <= 32rem)')",
    "matchMedia('(any-pointer: coarse)')",
    'const narrow=window.innerWidth < 610',
    'new ResizeObserver(onResize)',
    'new IntersectionObserver(watch)',
    'node.scrollIntoView()',
    'node.showModal()',
    'node.focus()',
    'document.activeElement?.blur()',
    'view.animate(frames, options)',
    'view.style.cssText += rules',
    "import './component.checks'",
  ])('rejects %s in a new client module', (text) => {
    for (const path of ['src/view.tsx', 'src/helper.ts', 'src/helper.js']) {
      expect(
        contractViolations('platform/device/device-client', [{ path, text }])
          .length
      ).toBeGreaterThan(0);
    }
  });
});

test('component references can resolve without access to tag factories', () => {
  expect(
    errors(
      "import type { JSX } from '@solidjs/web';import {dynamicComponent} from 'solid-js';const View = dynamicComponent(() => screens[route()]);const page=<View/>"
    )
  ).toEqual([]);
});

test.each([
  'position="absolute"',
  'position={"sticky"}',
  'position={floating ? "fixed" : "static"}',
  'lineHeight={2}',
  'opacity={state()}',
  'breakpoint={640}',
  'boxShadow={effect}',
])('rejects presentation on an application component via %s', (attribute) => {
  expect(errors('const v=<Wrapper ' + attribute + '/>').length).toBeGreaterThan(
    0
  );
});

test('a game can pass the current spatial state to another view', () => {
  expect(errors('const v=<Match position={record().position}/>')).toEqual([]);
  expect(
    errors('const v=<Match position="game:1:24:ab"/>', 'tests/board.tsx')
  ).toEqual([]);
});

test.each(['scripts/widget.tsx', 'scripts/compile.ts', 'scripts/mobile.mjs'])(
  'build helpers also enforce the rendering boundary in %s',
  (path) => {
    expect(
      errors("export * from '@platform/ui-client/button'", path).length
    ).toBeGreaterThan(0);
    expect(
      errors("document.createElement('button')", path).length
    ).toBeGreaterThan(0);
  }
);

test.each([
  'tests/render.tsx',
  'tests/support/prepare.ts',
  'src/render.test.tsx',
])(
  'application fixture %s can only import public rendering and testing contracts',
  (path) => {
    expect(
      errors(
        "import {TaskContext} from '@platform/ui-semantic-client/testing'",
        path
      )
    ).toEqual([]);
    for (const code of [
      "readFileSync(join(root,'control.module.css'),'utf8')",
      "Bun.file(new URL('../theme.scss', import.meta.url))",
      "fetch('/button.css')",
      "import {Button} from '@platform/ui-client/button'",
      "export * from '@platform/ui-shared/color-palette'",
      "import '@tailwindcss/vite'",
      "import('./colors.css')",
      "const library=import('@solidjs/web')",
    ])
      expect(errors(code, path).length).toBeGreaterThan(0);
  }
);

test('the domain supplies disclosure of a value rather than visibility', () => {
  expect(errors('const view=<Rating invisible />').length).toBeGreaterThan(0);
});

test('application fixtures use observations and semantic operations', () => {
  expect(
    errors('const el=<button>Go</button>', 'tests/feature.test.tsx').length
  ).toBeGreaterThan(0);
  expect(
    errors(
      "import {Observation} from '@platform/ui-evidence-client/testing';const el=<Observation>ready</Observation>",
      'tests/feature.test.tsx'
    )
  ).toEqual([]);
  expect(
    errors("import {Observation} from '@platform/ui-evidence-client/testing'")
      .length
  ).toBeGreaterThan(0);
});

test.each([
  'const view = <Form {...props} />',
  'const view = <Form width={200} />',
  'const view = <Form position="sticky" />',
  'const view = <Form style={appearance} />',
])('fixture rendering cannot bypass the contract via %s', (code) => {
  expect(errors(code, 'tests/support/prepare.tsx').length).toBeGreaterThan(0);
});

test.each([
  "{ density: 'compact' }",
  "{ component: 'Button' }",
  '{ testid, [name]: flag }',
  "online ? { float: 'left' } : undefined",
  '{ ...metadata }',
  "{ get raised() { return 'yes' } }",
])('observation metadata cannot supply presentation through %s', (value) => {
  expect(
    errors(action + 'const control = <Save dataSet={' + value + '}/>').length
  ).toBeGreaterThan(0);
  expect(
    errors('const task = { closeDataSet: ' + value + ' }').length
  ).toBeGreaterThan(0);
});

test('an action may report domain state and a stable identifier', () => {
  expect(
    errors(action + 'const control = <Save dataSet={{testid, reason: code}}/>')
  ).toEqual([]);
});

test.each([
  "'<button>Run</button>'",
  "'<fo' + 'rm action=/>'",
  '`<label>Source`',
])('application markup is rejected in %s', (text) => {
  expect(errors('const prompt=' + text)).not.toHaveLength(0);
});
test('only the public operation document compiler can be used', () => {
  expect(
    errors(
      "import {renderToolDocument} from '@platform/ui-tools-server/setup'; renderToolDocument(request)"
    )
  ).toEqual([]);
  expect(
    errors(
      "import {render} from '@platform/ui-tools-server/src/render'; render(task)"
    )
  ).not.toHaveLength(0);
});

test('developer commands cannot publish presentation code', () => {
  const files = [
    {
      path: 'scripts/setup.ts',
      text: "export const config='<form><input name=password></form>'",
    },
  ];
  expect(
    contractViolations('platform/build/workspace-cli-harness', files)
  ).not.toHaveLength(0);
});
test('reading a snapshot with a regular expression does not render markup', () => {
  expect(errors("const name=new RegExp('<p>(.*?)</p>')")).toEqual([]);
});

test('server test documents cannot reach application code', () => {
  const load =
    "import { captivePortal } from '@platform/ui-evidence-server/testing/portal'";
  expect(errors(load)).not.toHaveLength(0);
});

test.each([
  "import { Button } from '@platform/ui-client/button'",
  "import { COLOR_PALETTE } from '@platform/ui-shared/color-palette'",
  "import { SURFACE_ROLES } from '@platform/ui-shared/shadows'",
  "export * from '@product/ui-identity-harness/artwork'",
  "import('@platform/ui-evidence-server/proof')",
])('task scripts cannot bypass design system exports with %s', (text) => {
  const files = [{ path: 'scripts/setup.ts', text }];
  expect(
    contractViolations('platform/build/workspace-cli-harness', files)
  ).not.toHaveLength(0);
});
test('application code cannot import tooling artwork', () => {
  expect(
    errors(
      "import { renderBrandImage } from '@product/ui-identity-harness/artwork'"
    )
  ).not.toHaveLength(0);
});

test('only the SQLite worker imports a validated transaction asset', () => {
  const owner = 'platform/sql/sql-client-sqlite-web-client';
  const path = 'src/sqlite-worker-entry.ts';
  const text = 'import(sqliteProgramUrl(program.module))';
  expect(contractViolations(owner, [{ path, text }])).toEqual([]);
  expect(
    contractViolations(owner, [{ path, text: 'import(program.module)' }])
  ).toHaveLength(1);
  expect(errors(text)).toHaveLength(1);
});
