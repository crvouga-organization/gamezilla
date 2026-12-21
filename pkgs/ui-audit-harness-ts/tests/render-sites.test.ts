import { expect, test } from 'bun:test';
import { renderSites } from '../src/render-sites';

test('only tags imported from design-system client packages are render sites, with their owner', () => {
  const text = [
    "import { Button } from '@pkgs/ui-root-client-ts/button';",
    "import { Other } from 'somewhere-else';",
    'export function Screen() {',
    '  return <div><Button /><Other /></div>;',
    '}',
  ].join('\n');
  expect(renderSites('screen.tsx', text)).toEqual([
    {
      path: 'screen.tsx',
      line: 4,
      column: 15,
      component: 'Button',
      owner: 'Screen',
    },
  ]);
});
