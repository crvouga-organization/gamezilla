import { describe, expect, test } from 'bun:test';
import { contractViolations, semanticFindings } from './semantic-boundary';

const pkg = 'libs/client-client-ts';
const source = 'src/settings.tsx';
const action =
  "import { Action as Save } from '@pkgs/ui-root-client-ts/semantic-action';";
const primitive = '@pkgs/ui-root-client-ts/button';

function errors(text: string, path = source) {
  return contractViolations(pkg, [{ path, text }]);
}

describe('semantic contracts', () => {
  test.each([
    "import { Button as Save } from '" + primitive + "'",
    "export * from '" + primitive + "'",
    "export { Button } from '" + primitive + "'",
    "import type { ButtonProps } from '" + primitive + "'",
    "type X = import('" + primitive + "').ButtonProps",
    "const component = await import('" + primitive + "?raw')",
    "const component = require('" + primitive + "/index')",
    "import Button = require('" + primitive + "')",
    "import '../../../pkgs/ui-root-client-ts/src/button/index.tsx'",
    "import '@pkgs/ui-root-client-ts/private-action-policy'",
    "import '@pkgs/ui-root-client-ts/semantic-action/../button'",
    "import * as UI from '@pkgs/ui-root-client-ts/semantic-action'",
    "export * from '@pkgs/ui-root-client-ts/semantic-action'",
    "const action = import('@pkgs/ui-root-client-ts/semantic-action')",
    action + ' export { Save };',
    action + ' const Alias = Save as any;',
    action + ' export default (p) => <Save {...p} />;',
    action + ' const view = <Save {...({size:"sm"} as any)} />;',
    action + ' const view = <Save style:color="red" />;',
    action + ' const view = <Save variant="ghost" />;',
    action + ' const view = <Save classList={{ extra: true }} />;',
    action + ' const view = <Save as="button" />;',
    action + ' const view = <Save ref={el => el.focus()} />;',
    action + ' const view = <Save size={"sm" as never} />;',
    action + ' const view = <Save label={((label as any))} run={save} />;',
    "import { Switch } from '@pkgs/ui-root-client-ts/switch'",
    "import { Input } from '@ui-sdk/solid/input'",
    "import './custom.scss?inline'",
    "import { TextInput } from '@pkgs/ui-root-client-ts/text-input'",
    'const value = <input />',
    'const value = <Another style={{ background: color }} />',
    'const panel = import(path)',
    action + ' const view = <Save sx={{opacity: 0}} />;',
  ])('rejects %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

describe('semantic usage and inventory', () => {
  test('a wrapper cannot import a private renderer from plain TypeScript', () => {
    expect(
      errors("export * from '" + primitive + "';", 'src/actions.ts')
    ).toHaveLength(1);
  });

  test('effectful submissions and controlled decisions are allowed', () => {
    expect(
      errors(
        action +
          ' const view = <Save label={label} run={save} disabled={!valid()} />;'
      )
    ).toEqual([]);
  });

  test.each([
    ['const view = <div/>', 'intrinsic'],
    ["import 'styled-components'", 'ui-library'],
    ["export * from '@ui-sdk/core'", 'ui-library'],
    ['const lib = await import(name)', 'computed-module'],
    ['const view = <Other style={{left: 0}} />', 'styling'],
    ['const view = <Other {...props} />', 'forwarding'],
    ["window['matchMedia']('(max-width: 40px)')", 'render-api'],
    ["foo.style.setProperty('--custom','red')", 'render-api'],
    ["const view = <Other placement='right' />", 'presentation'],
    ["import './disguised.scss?inline'", 'stylesheet-import'],
  ])('inventory identifies %s', (text, kind) => {
    const hits = semanticFindings({ path: pkg + '/' + source, text });
    expect(hits.map((hit) => hit.kind)).toContain(kind);
  });
});
