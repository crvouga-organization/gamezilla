import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const UI_SOURCE_ROOTS = [
  '../../../../platform/ui/ui-client/src',
  '../../../play/game-ui-client/src',
  '../../../play/game-board-ui-client/src',
  '../../../spaces/space-ui-client/src',
  '../../../spaces/space-setup-client/src',
].map((path) => join(import.meta.dirname, path));
const uiPath = (file: string): string =>
  UI_SOURCE_ROOTS.map((dir) => join(dir, file)).find((path) =>
    existsSync(path)
  ) ?? join(UI_SOURCE_ROOTS[0] ?? '', file);

test("the word rack's corners stay hit two pixels in", () => {
  const css = readFileSync(uiPath('tile-rack/tile-rack.module.css'), 'utf8');
  const ruleOf = (selector: string) => {
    const open = css.indexOf('{', css.indexOf(`\n${selector} {`));
    return css.slice(open + 1, css.indexOf('}', open));
  };
  expect(ruleOf('.rack')).not.toMatch(/border-radius/);
  const tray = ruleOf('.rack::before');
  expect(tray).toMatch(/border-radius:\s*var\(--ui-radius-sm\)/);
  expect(tray).toMatch(/pointer-events:\s*none/);
});
